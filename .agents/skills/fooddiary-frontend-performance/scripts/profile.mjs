import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

// Keep this function self-contained. Playwright CLI runs it in its existing page session.
export async function profilePage(page, { ms = 3000, isolate = false, timers = false, via } = {}) {
    const original = new URL(page.url());
    if (
        original.username ||
        original.password ||
        !['http:', 'https:'].includes(original.protocol) ||
        !['localhost', '127.0.0.1', '[::1]'].includes(original.hostname)
    ) {
        throw Error('Choose a local FoodDiary page in a task-owned Chromium session.');
    }
    if (!Number.isInteger(ms) || ms < 500 || ms > 60000) throw Error('Choose a sample duration of 500 to 60000 ms.');
    if (via !== undefined && (!/^\/[\w/-]+$/.test(via) || via.startsWith('//') || via === original.pathname)) {
        throw Error('Choose a different local navigation path without query or fragment.');
    }
    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    const context = page.context();
    const cdp = await context.newCDPSession(page);
    const send = (method, args) => cdp.send(method, args);
    const report = { viewport, ms, samples: [], warnings: [] };
    const warn = text => report.warnings.push(text);
    const metrics = async () => Object.fromEntries((await send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
    const state = () =>
        page.evaluate(() => {
            const animations = [];
            for (const animation of document.getAnimations()) {
                if (animation.effect?.getTiming().iterations !== Infinity) continue;
                const name = animation.animationName ?? animation.constructor.name;
                const label = /^[\w-]{1,100}$/.test(name) ? name : 'other';
                const target = animation.effect.target;
                const group = label + (target instanceof SVGElement ? ' (SVG)' : '');
                let row = animations.find(item => item.group === group);
                if (!row) {
                    row = { group, running: 0, paused: 0 };
                    animations.push(row);
                }
                if (animation.playState === 'running') row.running++;
                if (animation.playState === 'paused') row.paused++;
            }
            return {
                visibility: document.visibilityState,
                focused: document.hasFocus(),
                reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
                animations,
            };
        });

    let requests = 0;
    const intervals = [];
    const callbacks = [];
    let tracing = false;
    let layers = [];
    const paints = new Map();
    const animatedLayers = new Set();
    let layersAvailable = false;
    const settle = () => page.waitForTimeout(500);
    const sample = async (phase, expected = 'focused') => {
        await settle();
        if (page.url() !== original.href) throw Error('Unexpected page change during measurement.');
        const before = await state();
        const start = await metrics();
        requests = 0;
        paints.clear();
        await page.waitForTimeout(ms);
        const end = await metrics();
        const counts = { requests };
        const after = await state();
        const observed = s => (s.visibility === 'hidden' ? 'hidden' : s.focused ? 'focused' : 'unfocused');
        const matched = observed(before) === expected && observed(after) === expected;
        if (tracing) intervals.push({ phase, matched, start: start.Timestamp, end: end.Timestamp, counts });
        const seconds = end.Timestamp - start.Timestamp;
        if (page.url() !== original.href || !(seconds > 0)) throw Error('Page changed or invalid CDP interval.');
        const rate = (key, scale = 1) => Math.round(((end[key] - start[key]) / seconds) * scale);
        const result = {
            phase,
            matched,
            ...after,
            durationMs: Math.round(seconds * 1000),
            msPerSecond: {
                main: rate('TaskDuration', 1000),
                script: rate('ScriptDuration', 1000),
                layout: rate('LayoutDuration', 1000),
                style: rate('RecalcStyleDuration', 1000),
            },
            perSecond: { layouts: rate('LayoutCount'), styleRecalculations: rate('RecalcStyleCount') },
            counts,
        };
        if (!matched) warn(phase + ' state not reproduced. Exclude this sample from comparisons.');
        if (matched && result.msPerSecond.main >= 200) warn(phase + ' has high main-thread activity at rest.');
        if (matched && result.perSecond.layouts >= 10) warn(phase + ' repeatedly lays out the page.');
        if (matched && expected !== 'focused' && after.animations.some(a => a.running)) {
            warn(phase + ' still has running infinite animations. Check whether they are needed.');
        }
        if (!matched && observed(before) !== observed(after)) result.startedAs = observed(before);
        if (phase === 'focused' && layersAvailable) {
            result.compositor = {
                animatedLayers: animatedLayers.size,
                layerPaints: [...animatedLayers].reduce((total, id) => total + (paints.get(id) ?? 0), 0),
            };
        }
        report.samples.push(result);
        return result;
    };

    async function inspectLayers() {
        cdp.on('LayerTree.layerTreeDidChange', event => {
            layers = event.layers ?? [];
        });
        cdp.on('LayerTree.layerPainted', ({ layerId }) => paints.set(layerId, (paints.get(layerId) ?? 0) + 1));
        await send('LayerTree.enable');
        for (let retry = 0; !layers.length && retry < 12; retry++) await page.waitForTimeout(100);
        for (const { layerId } of layers.slice(0, 200)) {
            const reasons = await send('LayerTree.compositingReasons', { layerId });
            if (reasons.compositingReasonIds.some(reason => /^Active\w+Animation$/.test(reason))) animatedLayers.add(layerId);
        }
        layersAvailable = layers.length > 0 && layers.length <= 200;
        if (!layersAvailable) warn('No stable bounded layer snapshot. Compositor evidence unavailable.');
    }

    async function stopTrace() {
        // Chrome can deliver the entire buffer at the end. Match its monotonic microseconds
        // against each Performance.Timestamp window instead of counting delivery-time events.
        const done = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve));
        await send('Tracing.end');
        tracing = false;
        const { dataLossOccurred } = await done;
        if (dataLossOccurred || callbacks.length === 100000) warn('Trace truncated. Callback counts are lower bounds.');
        for (const { phase, matched, start, end, counts } of intervals) {
            const hits = new Map();
            counts.timerFires = counts.animationFrameCallbacks = counts.maxFiresPerTimer = 0;
            for (const { time, timerId } of callbacks) {
                if (time < start || time >= end) continue;
                if (timerId === undefined) {
                    counts.animationFrameCallbacks++;
                } else {
                    counts.timerFires++;
                    const total = 1 + (hits.get(timerId) ?? 0);
                    hits.set(timerId, total);
                    counts.maxFiresPerTimer = Math.max(counts.maxFiresPerTimer, total);
                }
            }
            if (matched && counts.maxFiresPerTimer / (end - start) >= 20)
                warn(phase + ' has frequent callbacks from one timer. Check its lifetime and interval.');
        }
    }

    async function coverPage(newWindow) {
        const { targetInfo } = await send('Target.getTargetInfo');
        const phase = newWindow ? 'unfocused' : 'hidden';
        const target = await send('Target.createTarget', {
            url: 'about:blank',
            browserContextId: targetInfo.browserContextId,
            newWindow,
            background: false,
            ...(newWindow ? { width: 360, height: 260 } : {}),
        }).catch(() => null);
        if (!target) {
            warn(phase + ' target unavailable. Skipping this state.');
            return;
        }
        const { targetId } = target;
        try {
            await send('Target.activateTarget', { targetId });
            await sample(phase, phase);
        } finally {
            await send('Target.closeTarget', { targetId });
            await page.bringToFront();
        }
    }

    // Inline play state avoids a persistent Web Animations override of subsequent CSS focus changes.
    async function isolateAnimations(baseline) {
        const groups = await page.evaluate(() => [
            ...new Set(
                document
                    .getAnimations()
                    .filter(a => a instanceof CSSAnimation && a.playState === 'running' && a.effect?.getTiming().iterations === Infinity)
                    .map(a => a.animationName),
            ),
        ]);
        if (groups.length > 6) warn('Isolation limited to the first six CSS animation names.');
        report.isolation = [];
        for (const name of groups.slice(0, 6)) {
            const saved = await page.evaluateHandle(key => {
                const targets = new Set(
                    document
                        .getAnimations()
                        .filter(a => a.animationName === key && a.playState === 'running' && a.effect?.getTiming().iterations === Infinity)
                        .map(a => a.effect.target),
                );
                const undo = [];
                for (const el of targets) {
                    if (!el?.style) continue;
                    const value = el.style.getPropertyValue('animation-play-state');
                    const priority = el.style.getPropertyPriority('animation-play-state');
                    undo.push(() => el.style.setProperty('animation-play-state', value, priority));
                    el.style.setProperty('animation-play-state', 'paused', 'important');
                }
                return () => undo.forEach(restore => restore());
            }, name);
            try {
                const label = /^[\w-]{1,100}$/.test(name) ? name : 'other';
                const trial = await sample('pause ' + label);
                const paused = trial.animations.some(
                    a => (a.group === label || a.group === label + ' (SVG)') && a.paused > 0 && !a.running,
                );
                if (trial.matched && baseline.matched && paused) {
                    report.isolation.push({
                        animation: label,
                        savedMsPerSecond: baseline.msPerSecond.main - trial.msPerSecond.main,
                        savedLayoutsPerSecond: baseline.perSecond.layouts - trial.perSecond.layouts,
                    });
                } else {
                    warn('Could not verify isolated playback for ' + label + '.');
                }
            } finally {
                await saved.evaluate(restore => restore());
                await saved.dispose();
            }
        }
        report.isolation.sort((a, b) => b.savedMsPerSecond - a.savedMsPerSecond);
    }

    async function memoryCheck() {
        const timeOrigin = await page.evaluate(() => performance.timeOrigin);
        report.afterGC = [];
        // Warm up lazy routes before taking the first retained-size sample.
        for (let round = 0; round < 4; round++) {
            const link = page.locator('a[href="' + via + '"]:visible').first();
            await link.click({ timeout: 5000 });
            await page.waitForURL(original.origin + via, { timeout: 5000 });
            await settle();
            await page.goBack({ waitUntil: 'commit', timeout: 5000 });
            await page.waitForURL(url => url.href === original.href, { timeout: 5000 });
            await settle();
            if ((await page.evaluate(() => performance.timeOrigin)) !== timeOrigin)
                throw Error('Full navigation invalidated the SPA memory sample.');
            await send('HeapProfiler.collectGarbage');
            const m = await metrics();
            report.afterGC.push({ round, heapKiB: Math.round(m.JSHeapUsedSize / 1024), nodes: m.Nodes, listeners: m.JSEventListeners });
        }
        for (const key of ['heapKiB', 'nodes', 'listeners']) {
            if (report.afterGC.every((row, i, rows) => !i || row[key] > rows[i - 1][key])) {
                warn('Steady growth in ' + key + ' after GC. Repeat and inspect retained objects before concluding a leak.');
            }
        }
    }

    try {
        await page.bringToFront();
        await send('Performance.enable');
        await send('Network.enable');
        cdp.on('Network.requestWillBeSent', () => requests++);
        await send('Emulation.setFocusEmulationEnabled', { enabled: false });
        await inspectLayers().catch(() => warn('Layer inspection unavailable.'));
        if (timers) {
            const { frameTree } = await send('Page.getFrameTree');
            cdp.on('Tracing.dataCollected', ({ value }) => {
                for (const e of value) {
                    if (e.args?.data?.frame !== frameTree.frame.id) continue;
                    if (callbacks.length >= 100000) return;
                    if (e.name === 'TimerFire') callbacks.push({ time: e.ts / 1e6, timerId: e.args.data.timerId });
                    if (e.name === 'FireAnimationFrame') callbacks.push({ time: e.ts / 1e6 });
                }
            });
            await send('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReportEvents' });
            tracing = true;
        }
        await sample('focused');
        await send('LayerTree.disable').catch(() => {});
        await coverPage(true);
        await coverPage(false);
        const restored = await sample('restored');
        if (tracing) await stopTrace();
        if (isolate) await isolateAnimations(timers ? await sample('untraced baseline') : restored);
        if (via) {
            await send('Network.disable');
            await memoryCheck();
        }
        return report;
    } finally {
        if (tracing) await send('Tracing.end').catch(() => {});
        await cdp.detach();
    }
}

// Only a validated session ID and a locally generated relative filename reach the shell.
async function run() {
    const { values } = parseArgs({
        options: {
            session: { type: 'string' },
            ms: { type: 'string' },
            isolate: { type: 'boolean' },
            timers: { type: 'boolean' },
            via: { type: 'string' },
            help: { type: 'boolean' },
        },
    });
    if (values.help) {
        console.log(
            'node .agents/skills/fooddiary-frontend-performance/scripts/profile.mjs --session NAME [--ms 3000] [--timers] [--isolate] [--via /products]',
        );
        return;
    }
    const { session, ms, ...options } = values;
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(session ?? '')) throw Error('Pass --session for the task-owned Playwright CLI session.');
    if (ms !== undefined) options.ms = Number(ms);
    mkdirSync('.artifacts', { recursive: true });
    const dir = mkdtempSync('.artifacts/fd-profile-');
    const file = dir + '/run.js';
    try {
        writeFileSync(file, 'async page => (' + profilePage.toString() + ')(page,' + JSON.stringify(options) + ')');
        const command = 'npx --offline --yes --package=@playwright/cli playwright-cli -s=' + session + ' --raw run-code --filename ' + file;
        const raw = execSync(command, { encoding: 'utf8', stdio: 'pipe', maxBuffer: 4 * 1024 * 1024 });
        const result = JSON.parse(raw);
        if (!result?.samples?.length) throw Error();
        console.log(JSON.stringify(result, null, 2));
    } catch {
        throw Error(
            'No complete profile. Check the named Chrome session, local page, cached @playwright/cli and optional navigation path. Retry without extra probes.',
        );
    } finally {
        rmSync(file, { force: true });
        rmdirSync(dir);
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    run().catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    });
}

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { profilePage } from './profile.mjs';

test('refuses non-local pages, unsafe navigation and unbounded samples before attaching', async () => {
    for (const url of ['https://example.org/', 'http://localhost.example.org/', 'file:///etc/', 'http://sample@localhost/']) {
        await assert.rejects(profilePage({ url: () => url }), /local FoodDiary/);
    }
    const local = { url: () => 'http://localhost:4200/dashboard' };
    for (const via of ['//example.org', '/dashboard', '/other?value=1', '/x#y']) {
        await assert.rejects(profilePage(local, { via }), /navigation path/);
    }
    for (const ms of [0, 60001, NaN]) await assert.rejects(profilePage(local, { ms }), /duration/);
});

test('counts callbacks and network traffic, checks state, isolates motion and leaves the local page intact', async t => {
    const require = createRequire(new URL('../../../../FoodDiary.Web.Client/package.json', import.meta.url));
    const { chromium } = require('playwright');
    const browser = await chromium.launch({ channel: 'chrome' });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const original = 'http://127.0.0.1:4200/fixture';
    await page.route('**/*', route =>
        route.request().isNavigationRequest()
            ? route.fulfill({
                  contentType: 'text/html',
                  body: `
            <style>@keyframes pulse { to { width: 200px } } span { display: block; width: 40px; animation: pulse 1s infinite }</style>
            <span style="animation-play-state: running">private-marker</span>
            <a href="/other">Next</a>
            <script>
                document.querySelector('a').onclick = event => {
                    event.preventDefault();
                    history.pushState(null, '', '/other');
                };
                setInterval(() => {}, 25);
                setInterval(() => fetch('/private-marker'), 150);
                requestAnimationFrame(function tick() { requestAnimationFrame(tick) });
            </script>`,
              })
            : route.fulfill({ status: 204 }),
    );
    await page.goto(original);
    const result = await profilePage(page, { ms: 700, isolate: true, timers: true, via: '/other' });
    const [focused] = result.samples;
    assert.ok(focused.counts.requests > 0);
    assert.ok(focused.counts.maxFiresPerTimer > 1);
    assert.ok(focused.counts.animationFrameCallbacks > 0);
    assert.ok(Number.isFinite(focused.msPerSecond.main));
    assert.equal(focused.animations[0].running, 1);
    const baseline = result.samples.find(s => s.phase === 'untraced baseline');
    const paused = result.samples.find(s => s.phase === 'pause pulse');
    assert.equal(paused.animations[0].paused, 1);
    assert.equal(baseline.counts.timerFires, undefined);
    if (baseline.matched && paused.matched) {
        assert.equal(result.isolation[0].savedMsPerSecond, baseline.msPerSecond.main - paused.msPerSecond.main);
        assert.ok(result.isolation[0].savedLayoutsPerSecond > 0);
    }
    for (const sample of result.samples) {
        if (sample.phase === 'hidden' && sample.visibility !== 'hidden') assert.equal(sample.matched, false);
        if (sample.phase === 'unfocused' && sample.focused) assert.equal(sample.matched, false);
    }
    assert.equal(result.afterGC.length, 4);
    for (const row of result.afterGC) assert.ok(row.nodes > 0 && row.heapKiB > 0 && row.listeners > 0);
    assert.ok(!JSON.stringify(result).includes('private-marker'));
    assert.equal(await page.locator('span').evaluate(el => el.style.animationPlayState), 'running');
    assert.equal(page.url(), original);
    assert.equal(page.context().pages().length, 1);
});

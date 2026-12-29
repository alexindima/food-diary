import { execFile, execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

import { createPreview, host, localHost, origin } from './gateway.mjs';
import { angularArgs, createLocalSession, desktopUrl } from './local.mjs';
import { checkManifest, createPhoneTunnel } from './tunnel.mjs';

const client = resolve(import.meta.dirname, '../..');
const directory = join(homedir(), '.cloudflared', 'fooddiary-phone');
const api = 'http://127.0.0.1:5300';
const frontend = desktopUrl(process.argv.includes('--ipv4'));
// Keep probes and the phone on the Angular listener even if localhost resolves to another checkout on ::1.
const angularOrigin = desktopUrl(true);
const runtime = createHash('sha256').update(client).digest('hex');
const children = new Set();
const localPage = 'http://' + localHost;
const options = { windowsHide: true, cwd: client };
const execute = promisify(execFile);
const desktopOnly = process.argv.includes('--desktop-only');
let gateway;

function report(message) {
    console.log(new Date().toISOString() + ' ' + message);
}

const phone = createPhoneTunnel({
    async prepare(signal) {
        const args = await configureTunnel(signal);
        signal.throwIfAborted();
        await once(gateway.listen({ port: 4216, host: '127.0.0.1', signal }), 'listening', { signal });
        return args;
    },
    launch: (args, signal) => spawn('cloudflared', args, { ...options, signal, stdio: ['ignore', 'inherit', 'inherit'] }),
    probe: signal => checkManifest(origin, signal),
    log: message => report(message + ' ' + origin),
});

const session = createLocalSession({
    startApi,
    startFrontend,
    desktopOnly,
    enablePhone: phone.start,
    stopPhone: phone.stop,
    onPhoneError: error => report('Phone offline. ' + error.message),
});

function shutdown(status = 0) {
    phone.stop();
    for (const child of children) {
        if (child.exitCode !== null || !child.pid) continue;
        if (process.platform === 'win32') {
            // dotnet run starts its own API process. Only terminate trees created here.
            try {
                execFileSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { ...options, stdio: 'ignore' });
            } catch {
                child.kill();
            }
        } else child.kill();
    }
    process.exit(status);
}

function start(command, args, recover) {
    const child = spawn(command, args, { ...options, stdio: ['ignore', 'inherit', 'inherit'] });
    children.add(child);
    child.on('error', () => {
        console.error('Unable to start ' + command);
        shutdown(1);
    });
    child.once('exit', (code, signal) => {
        children.delete(child);
        report(command + ' stopped (' + (signal ?? code) + ').');
        if (recover && session.desktopReady) {
            report('Restarting Angular and preserving the selected phone mode.');
            void recover().catch(fatal);
            return;
        }
        shutdown(1);
    });
}

async function cloudflared(args, signal) {
    try {
        const { stdout } = await execute('cloudflared', args, { ...options, signal, timeout: 20_000 });
        return stdout;
    } catch (error) {
        // Do not copy command arguments or credentials from stderr into diagnostics.
        throw new Error('Cloudflare ' + args[1] + ' failed (' + (error.code ?? 'timeout') + ')', { cause: error });
    }
}

async function configureTunnel(signal) {
    const name = 'fooddiary-local';
    const tunnels = JSON.parse(await cloudflared(['tunnel', 'list', '--name', name, '-o', 'json'], signal));
    signal.throwIfAborted();
    const tunnel = tunnels.find(item => item.name === name);
    if (!tunnel || !/^[a-f0-9-]{36}$/.test(tunnel.id)) throw new Error('Missing fooddiary-local tunnel.');
    // A previous connection may linger briefly. Recheck ownership on the next retry.
    if (tunnel.connections?.length) throw new Error('fooddiary-local is already in use');
    // Leave the regular tunnel configuration, the admin panel and Storybook alone.
    const profile = join(directory, 'config.yml');
    writeFileSync(
        profile,
        [
            'tunnel: ' + tunnel.id,
            'credentials-file: ' + JSON.stringify(join(homedir(), '.cloudflared', tunnel.id + '.json')),
            'ingress:',
            '  - hostname: ' + host,
            '    service: http://127.0.0.1:4216',
            '  - service: http_status:404',
            '',
        ].join('\n'),
    );
    const args = ['tunnel', '--config', profile];
    await cloudflared([...args, 'ingress', 'validate'], signal);
    return [...args, 'run', tunnel.id];
}

async function ready(url, check = response => response.ok) {
    try {
        const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(4500) });
        const result = await check(response);
        if (!response.bodyUsed) await response.body?.cancel();
        return result;
    } catch {
        return false;
    }
}

async function waitFor(url, check, seconds = 300) {
    const end = Date.now() + seconds * 1000;
    while (Date.now() < end) {
        if (await ready(url, check)) return;
        await delay(1500);
    }
    throw new Error('Timed out waiting for ' + url);
}

async function startApi() {
    const health = api + '/health/ready';
    if (!(await ready(health))) {
        if (await ready(health, () => true)) throw new Error('Local API is running but not ready. Check its dependencies.');
        start('dotnet', ['run', '--project', '../FoodDiary.Web.Api', '--launch-profile', 'http']);
    }
    await waitFor(health);
}

async function startFrontend() {
    if (await ready(frontend, () => true)) throw new Error(frontend + ' is occupied. Leave the other checkout running separately.');
    start(process.execPath, angularArgs(frontend), session.recoverFrontend);
    await waitFor(
        angularOrigin + '/assets/manifest.webmanifest',
        async response => response.ok && (await response.json()).name === 'Food Diary',
    );
    console.log('Desktop ready at ' + frontend);
    return frontend;
}

function onControl(req, res) {
    if (req.headers['x-fd-runtime'] !== runtime) return res.writeHead(409).end();
    if (req.url === '/stop') return res.writeHead(204).end(() => shutdown());
    if (req.url === '/desktop' || req.url === '/start') {
        const enabled = req.url === '/start';
        if (!enabled) report('Phone disabled by a desktop-only or stop-phone request.');
        void session.setPhone(enabled);
    }
    const state = { frontend, desktopReady: session.desktopReady, phone: phone.status };
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(state));
}

async function run() {
    const stopPhoneOnly = process.argv.includes('--stop-phone');
    const stopAll = process.argv.includes('--stop');
    const action = stopAll ? '/stop' : stopPhoneOnly || desktopOnly ? '/desktop' : '/start';
    const response = await fetch(localPage + action, {
        method: 'POST',
        headers: { 'x-fd-runtime': runtime },
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
    }).catch(error => {
        if (error.cause?.code !== 'ECONNREFUSED') throw error;
    });
    if (response) {
        if (!response.ok) throw new Error('The local control port belongs to another runtime.');
        if (!stopAll) console.log(await response.json());
        return;
    }
    if (stopAll || stopPhoneOnly) return;
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const preview = createPreview({ directory, frontend: angularOrigin, api, onControl });
    gateway = preview.gateway;
    await once(preview.pairing.listen(4217, '127.0.0.1'), 'listening');
    report(desktopOnly ? 'Starting desktop only.' : 'Starting desktop and phone at ' + origin);
    await session.start();
}

function fatal(error) {
    console.error(error.message);
    shutdown(1);
}

process.once('SIGINT', () => shutdown());
process.once('SIGTERM', () => shutdown());
run().catch(fatal);

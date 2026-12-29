import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { test } from 'node:test';

import { createPreview } from './gateway.mjs';

const host = 'dev.fooddiary.club';
const origin = `https://${host}`;

async function listen(t, server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server[Symbol.asyncDispose]());
    return `http://127.0.0.1:${server.address().port}`;
}

async function preview(t) {
    const directory = mkdtempSync(join(tmpdir(), 'fd-phone-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const calls = [];
    const upstream = name =>
        listen(
            t,
            createServer((req, res) => {
                calls.push({ url: req.url, headers: req.headers });
                res.end(name);
            }),
        );
    const options = { directory, frontend: await upstream('client'), api: await upstream('api') };
    const { gateway, pairing } = createPreview(options);
    return { gateway: await listen(t, gateway), pairing: await listen(t, pairing), calls, options };
}

async function send(url, path, headers = {}, method = 'GET') {
    const req = request(url, { path, method, headers: { host, ...headers }, signal: AbortSignal.timeout(5000) });
    req.end();
    const [res] = await once(req, 'response');
    return { status: res.statusCode, headers: res.headers, body: await buffer(res) };
}

test('Android can fetch install metadata before pairing, but the app, API and live updates stay private', async t => {
    const { gateway, calls } = await preview(t);
    const manifest = await send(gateway, '/assets/manifest.webmanifest?v=1');
    assert.equal(manifest.status, 200);
    assert.equal(JSON.parse(manifest.body).name, 'Food Diary Local');
    for (const size of [192, 512]) {
        const icon = await send(gateway, `/assets/pwa/local-${size}.png`);
        assert.equal(icon.status, 200);
        assert.equal(icon.body.readUInt32BE(16), size);
    }
    for (const path of ['/main.js', '/api/v1/features', '/assets/pwa/unknown.png']) {
        assert.equal((await send(gateway, path)).status, 403);
    }
    const upgrade = await send(gateway, '/?vite', { origin, connection: 'upgrade', upgrade: 'websocket' });
    assert.equal(upgrade.status, 403);
    assert.deepEqual(calls, []);
});

test('a local one-time pairing grants access to the client and local API without forwarding the preview cookie', async t => {
    const { pairing, gateway, calls, options } = await preview(t);
    assert.equal((await send(pairing, '/')).status, 403);
    const page = await send(pairing, '/', { host: '127.0.0.1:4217' });
    const code = /href="https:\/\/dev\.fooddiary\.club\/__pair#([^"]+)"/u.exec(page.body.toString())?.[1];
    assert.ok(code);
    const pair = from => send(gateway, '/__pair', { origin: from, 'x-pair-code': code }, 'POST');
    assert.equal((await pair('https://other.invalid')).status, 403);
    const result = await pair(origin);
    assert.equal(result.status, 204);
    assert.equal((await pair(origin)).status, 403);
    const [cookie, ...attributes] = result.headers['set-cookie'][0].split(/;\s*/u);
    assert.ok(cookie.startsWith('__Host-fd-preview='));
    for (const flag of ['Secure', 'HttpOnly', 'Path=/', 'SameSite=Lax']) assert.ok(attributes.includes(flag));
    assert.equal((await send(gateway, '/', { cookie })).body.toString(), 'client');
    assert.equal((await send(gateway, '/', { cookie, 'x-forwarded-proto': 'http' })).status, 403);
    const restarted = await listen(t, createPreview(options).gateway);
    const api = await send(restarted, '/api/v1/features', { cookie: `${cookie}; session=test` });
    assert.equal(api.body.toString(), 'api');
    assert.deepEqual(
        calls.map(call => call.url),
        ['/', '/api/v1/features'],
    );
    assert.equal(calls[1].headers.host, host);
    assert.equal(calls[1].headers['x-forwarded-proto'], 'https');
    assert.equal(calls[1].headers.cookie, 'session=test');
});

test('an external PWA launch can recover an existing Strict cookie from inside the app', async t => {
    const { pairing, gateway, calls } = await preview(t);
    const page = await send(pairing, '/', { host: '127.0.0.1:4217' });
    const code = /__pair#([^"]+)"/u.exec(page.body.toString())?.[1];
    const paired = await send(gateway, '/__pair', { origin, 'x-pair-code': code }, 'POST');
    const cookie = paired.headers['set-cookie'][0].split(';')[0];
    const launch = await send(gateway, '/', { accept: 'text/html', 'sec-fetch-site': 'cross-site' });
    assert.match(launch.body.toString(), /__pair\/resume/u);
    const resume = headers => send(gateway, '/__pair/resume', headers, 'POST');
    assert.equal((await resume({ origin })).status, 403);
    assert.equal((await resume({ cookie, origin: 'https://other.invalid' })).status, 403);
    const recovered = await resume({ cookie, origin });
    assert.equal(recovered.status, 204);
    assert.match(recovered.headers['set-cookie'][0], /SameSite=Lax/u);
    assert.deepEqual(calls, []);
});

test('a standalone profile can enter a one-time desktop PIN without opening another browser', async t => {
    const { pairing, gateway } = await preview(t);
    const desktop = async () => (await send(pairing, '/', { host: '127.0.0.1:4217' })).body.toString();
    const redeem = async value => (await send(gateway, '/__pair', { origin, 'x-pair-code': value }, 'POST')).status;
    const pin = html => /<strong>(\d{6})<\/strong>/u.exec(html)?.[1];
    const first = await desktop();
    assert.ok(pin(first));
    const wrong = pin(first) === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) assert.equal(await redeem(wrong), 403);
    assert.equal(await redeem(pin(first)), 403);
    assert.equal(await redeem(/__pair#([^"]+)"/u.exec(first)[1]), 204);
    const next = await desktop();
    assert.equal(await redeem(pin(next)), 204);
    assert.equal(await redeem(pin(next)), 403);
    assert.equal(await redeem(/__pair#([^"]+)"/u.exec(next)[1]), 403);
});

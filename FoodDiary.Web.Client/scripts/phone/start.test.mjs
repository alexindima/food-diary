import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';

import { angularArgs, createLocalSession, desktopUrl } from './local.mjs';

const desktop = 'http://localhost:4200';

function runtime(t) {
    return {
        startApi: t.mock.fn(async () => {}),
        startFrontend: t.mock.fn(async () => desktop),
        enablePhone: t.mock.fn(async () => {}),
        stopPhone: t.mock.fn(),
        onPhoneError: t.mock.fn(),
    };
}

test('local development shares one Angular server with the phone by default', async t => {
    const services = runtime(t);
    assert.equal(await createLocalSession(services).start(), desktop);
    assert.equal(services.startApi.mock.callCount(), 1);
    assert.equal(services.startFrontend.mock.callCount(), 1);
    assert.equal(services.enablePhone.mock.callCount(), 1);
    assert.equal(services.enablePhone.mock.calls[0].arguments[0], desktop);
    assert.equal(services.onPhoneError.mock.callCount(), 0);
});

test('desktop-only mode skips Cloudflare', async t => {
    const services = runtime(t);
    assert.equal(await createLocalSession({ ...services, desktopOnly: true }).start(), desktop);
    assert.equal(services.startApi.mock.callCount(), 1);
    assert.equal(services.startFrontend.mock.callCount(), 1);
    assert.equal(services.enablePhone.mock.callCount(), 0);
});

test('a tunnel failure leaves the same desktop server available', async t => {
    const services = runtime(t);
    const offline = new Error('Cloudflare unavailable');
    services.enablePhone.mock.mockImplementation(async () => {
        throw offline;
    });
    assert.equal(await createLocalSession(services).start(), desktop);
    assert.equal(services.onPhoneError.mock.callCount(), 1);
    assert.equal(services.onPhoneError.mock.calls[0].arguments[0], offline);
    assert.equal(services.startFrontend.mock.callCount(), 1);
});

for (const service of ['startApi', 'startFrontend']) {
    test(`${service} failure prevents publishing an incomplete runtime`, async t => {
        const services = runtime(t);
        const failure = new Error(service);
        services[service].mock.mockImplementation(async () => {
            throw failure;
        });
        await assert.rejects(createLocalSession(services).start(), failure);
        assert.equal(services.enablePhone.mock.callCount(), 0);
        assert.equal(services.onPhoneError.mock.callCount(), 0);
    });
}

test('Angular recovery keeps the API and restores a phone enabled after a desktop-only launch', async t => {
    const services = runtime(t);
    const session = createLocalSession({ ...services, desktopOnly: true });
    await session.start();
    await session.setPhone(true);
    await session.recoverFrontend();
    assert.equal(session.desktopReady, true);
    assert.equal(services.stopPhone.mock.callCount(), 1);
    assert.equal(services.startApi.mock.callCount(), 1);
    assert.equal(services.startFrontend.mock.callCount(), 2);
    assert.equal(services.enablePhone.mock.callCount(), 2);
});

test('a manual phone stop while Angular starts or restarts takes precedence', async t => {
    const services = runtime(t);
    const session = createLocalSession(services);
    const opening = session.start();
    await session.setPhone(false);
    await opening;
    assert.equal(services.enablePhone.mock.callCount(), 0);
    await session.setPhone(true);
    const recovery = session.recoverFrontend();
    assert.equal(session.desktopReady, false);
    await session.setPhone(false);
    await recovery;
    assert.equal(services.enablePhone.mock.callCount(), 1);
});

test('a failed Angular restart cannot expose another checkout through the phone gateway', async t => {
    const services = runtime(t);
    const session = createLocalSession(services);
    await session.start();
    services.startFrontend.mock.mockImplementation(async () => {
        throw new Error('occupied');
    });
    await assert.rejects(session.recoverFrontend(), /occupied/u);
    await session.setPhone(true);
    assert.equal(session.desktopReady, false);
    assert.equal(services.stopPhone.mock.callCount(), 1);
    assert.equal(services.enablePhone.mock.callCount(), 1);
});

test('both loopback addresses use the fixed desktop port', () => {
    assert.equal(desktopUrl(), desktop);
    assert.equal(desktopUrl(true), 'http://127.0.0.1:4200');
    assert.deepEqual(angularArgs(desktopUrl()), angularArgs(desktopUrl(true)), 'Both desktop URLs must use the same Angular listener.');
});

test('Node receives the larger heap limit before the Angular entry point', () => {
    const args = angularArgs(desktopUrl(true));
    const entry = args.indexOf('node_modules/@angular/cli/bin/ng.js');
    assert.ok(entry > 0);
    const heap = execFileSync(process.execPath, [...args.slice(0, entry), '-p', "require('node:v8').getHeapStatistics().heap_size_limit"]);
    assert.ok(Number(heap) >= 12 * 1024 ** 3);
    assert.deepEqual(args.slice(entry + 1), ['serve', '--configuration=local', '--port=4200']);
});

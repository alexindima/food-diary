import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';

import { checkManifest, createPhoneTunnel } from './tunnel.mjs';

test('only a public Food Diary Local manifest or explicit tunnel outage is conclusive', async t => {
    const signal = new AbortController().signal;
    const responses = [
        Response.json({ name: 'Food Diary Local' }),
        Response.json({ name: 'Food Diary' }),
        new Response('error code: 1033', { status: 530 }),
        new Response('error code: 1016', { status: 530 }),
        new Response('error code: 1033', { status: 502 }),
    ];
    t.mock.method(globalThis, 'fetch', async () => {
        if (!responses.length) throw new Error('network offline');
        return responses.shift();
    });
    for (const result of ['online', 'unreachable', '1033', 'unreachable', 'unreachable', 'unreachable']) {
        assert.equal(await checkManifest('https://preview.example.test', signal), result);
    }
});

function preview(t, { prepare = async () => [], probe = async () => 'online' } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const children = [];
    const check = t.mock.fn(prepare);
    const phone = createPhoneTunnel({
        prepare: check,
        launch(args, signal) {
            const child = Object.assign(new EventEmitter(), { args, signal });
            children.push(child);
            return child;
        },
        probe,
        log: () => {},
    });
    t.after(() => phone.stop());
    async function tick(ms) {
        t.mock.timers.tick(ms);
        await setImmediate();
    }
    return { phone, children, check, tick };
}

test('duplicate starts and a child error followed by exit schedule only one replacement', async t => {
    const { phone, children, check, tick } = preview(t);
    phone.start();
    phone.start();
    await setImmediate();
    assert.equal(phone.status, 'online');
    phone.start();
    children[0].emit('error', new Error('connector lost'));
    children[0].emit('exit', 1);
    await setImmediate();
    assert.equal(phone.status, 'retrying');
    await tick(4999);
    assert.equal(check.mock.callCount(), 1);
    await tick(1);
    assert.equal(check.mock.callCount(), 2);
    assert.equal(children.length, 2);
    assert.equal(phone.status, 'online');
    children[1].emit('exit', 1);
    await setImmediate();
    phone.stop();
    phone.stop();
    await tick(120_000);
    assert.equal(phone.status, 'offline');
    assert.equal(check.mock.callCount(), 2);
});

test('retries check tunnel ownership each time and cap the delay at one minute', async t => {
    let busy = true;
    const { phone, children, check, tick } = preview(t, {
        prepare: async () => {
            if (busy) throw new Error('another connector is active');
            return ['run'];
        },
    });
    phone.start();
    await setImmediate();
    for (const seconds of [5, 10, 20, 40, 60, 60]) {
        const attempts = check.mock.callCount();
        await tick(seconds * 1000 - 1);
        assert.equal(check.mock.callCount(), attempts);
        await tick(1);
        assert.equal(check.mock.callCount(), attempts + 1);
        assert.equal(children.length, 0);
    }
    busy = false;
    await tick(60_000);
    assert.deepEqual(children[0].args, ['run']);
    assert.equal(phone.status, 'online');
});

test('a stopped preparation cannot launch a duplicate or cancel a newer connection', async t => {
    const pending = Promise.withResolvers();
    const { phone, children, check, tick } = preview(t);
    check.mock.mockImplementationOnce(() => pending.promise);
    phone.start();
    await setImmediate();
    assert.equal(phone.status, 'connecting');
    phone.stop();
    assert.equal(check.mock.calls[0].arguments[0].aborted, true);
    phone.start();
    await setImmediate();
    pending.resolve(['stale']);
    await setImmediate();
    await tick(30_000);
    assert.equal(children.length, 1);
    assert.deepEqual(children[0].args, []);
    assert.equal(children[0].signal.aborted, false);
    assert.equal(phone.status, 'online');
});

test('only three consecutive 1033 responses restart a running connector', async t => {
    let result = 'online';
    const { phone, children, tick } = preview(t, { probe: async () => result });
    phone.start();
    await setImmediate();
    for (result of ['1033', '1033', 'unreachable', 'unreachable', 'unreachable', '1033', 'online', '1033', '1033']) {
        await tick(30_000);
        assert.equal(children[0].signal.aborted, false);
    }
    await tick(30_000);
    assert.equal(children[0].signal.aborted, true);
    assert.equal(phone.status, 'retrying');
    result = 'online';
    await tick(5000);
    assert.equal(children.length, 2);
    assert.equal(phone.status, 'online');
});

test('a startup timeout stops the old process and a manual stop cancels an outstanding manifest check', async t => {
    const pending = Promise.withResolvers();
    const { phone, children, tick } = preview(t, { probe: async () => (children.length === 1 ? 'unreachable' : pending.promise) });
    phone.start();
    await setImmediate();
    await tick(60_000);
    assert.equal(phone.status, 'retrying');
    assert.equal(children[0].signal.aborted, true);
    await tick(5000);
    assert.equal(phone.status, 'connecting');
    phone.stop();
    pending.resolve('online');
    await setImmediate();
    assert.equal(children[1].signal.aborted, true);
    assert.equal(phone.status, 'offline');
});

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { ensureOpenApiGeneratorJar } from './openapi-generator-jar.mjs';

const bytes = Buffer.from('pinned generator fixture');
const pin = { version: '1.2.3', sha256: createHash('sha256').update(bytes).digest('hex') };
const jarName = `openapi-generator-cli-${pin.version}.jar`;

async function fixture(t) {
    const root = await mkdtemp(join(tmpdir(), 'fooddiary-openapi-generator-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    return root;
}

test('downloads the same pinned generator from the mirror on HTTP 429 and reuses it offline', async t => {
    const root = await fixture(t);
    const requests = [];
    const downloaded = await ensureOpenApiGeneratorJar(root, pin, url => {
        requests.push(url.hostname);
        assert.equal(url.pathname, `/maven2/org/openapitools/openapi-generator-cli/${pin.version}/${jarName}`);
        return requests.length === 1 ? new Response(null, { status: 429 }) : new Response(bytes);
    });

    assert.deepEqual(requests, ['repo.maven.apache.org', 'maven-central.storage-download.googleapis.com']);
    assert.deepEqual(await readFile(downloaded), bytes);
    const offline = await ensureOpenApiGeneratorJar(root, pin, () => assert.fail('The cached generator should be used offline.'));
    assert.equal(offline, downloaded);
});

test('rejects unverified bytes from the mirror and does not save them', async t => {
    const root = await fixture(t);
    const fetchJar = url =>
        url.hostname === 'repo.maven.apache.org' ? new Response(null, { status: 503 }) : new Response('unexpected generator');

    await assert.rejects(ensureOpenApiGeneratorJar(root, pin, fetchJar), /checksum mismatch/u);
    await assert.rejects(readFile(join(root, 'tools', jarName)), { code: 'ENOENT' });
});

test('checks the checksum of a restored cache entry before returning it', async t => {
    const root = await fixture(t);
    await mkdir(join(root, 'tools'));
    await writeFile(join(root, 'tools', jarName), 'unverified cache entry');

    await assert.rejects(
        ensureOpenApiGeneratorJar(root, pin, () => assert.fail('An existing cache entry should be verified first.')),
        /checksum mismatch/u,
    );
});

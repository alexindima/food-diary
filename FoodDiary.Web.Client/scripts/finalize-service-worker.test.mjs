import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Generator } from '@angular/service-worker/config';

import { assertDeferredPublicStartup, collectStartupJavascript, splitServiceWorkerJavascript } from './finalize-service-worker.mjs';

const stats = {
    outputs: {
        'main-A.js': {
            entryPoint: 'src/main.ts',
            imports: [
                { path: 'shared-B.js', kind: 'import-statement' },
                { path: 'private-C.js', kind: 'dynamic-import' },
                { path: 'https://example.com/external.js', kind: 'import-statement', external: true },
            ],
        },
        'landing-D.js': {
            entryPoint: 'src/app/features/public/pages/landing/main.ts',
            imports: [{ path: 'shared-B.js', kind: 'import-statement' }],
        },
        'shared-B.js': { imports: [{ path: 'main-A.js', kind: 'import-statement' }] },
        'polyfills-E.js': { entryPoint: 'angular:polyfills', imports: [] },
        'private-C.js': { imports: [] },
    },
};

test('public startup retains lazy feature code outside its static graph', () => {
    const fixture = structuredClone(stats);
    for (const input of [
        'projects/fd-tour/src/lib/fd-tour-host.ts',
        'src/app/components/shared/app-update-notice/app-update-notice.ts',
        'src/app/components/shared/unsaved-changes-dialog/unsaved-changes-dialog.ts',
        'src/app/features/public/components/public-site-header/public-install-instructions.ts',
        'src/app/shared/api/export.service.ts',
        'src/app/shared/api/sdk/generated/api/telegram-auth.service.ts',
    ]) {
        fixture.outputs['private-C.js'].inputs = { [input]: { bytesInOutput: 100 } };
        assert.doesNotThrow(() => assertDeferredPublicStartup(fixture));
        fixture.outputs['shared-B.js'].inputs = fixture.outputs['private-C.js'].inputs;
        assert.throws(() => assertDeferredPublicStartup(fixture), /Deferred feature in public startup/u);
        delete fixture.outputs['shared-B.js'].inputs;
    }
});

const createManifest = () => ({
    index: '/index.html',
    assetGroups: [
        {
            name: 'app',
            installMode: 'prefetch',
            updateMode: 'prefetch',
            urls: ['/index.html', '/styles.css', ...Object.keys(stats.outputs).map(name => `/${name}`)],
        },
        { name: 'lazy-javascript', installMode: 'lazy', updateMode: 'prefetch', urls: [] },
        { name: 'images', urls: ['/logo.svg'] },
    ],
    hashTable: Object.fromEntries(
        ['/index.html', '/styles.css', '/logo.svg', ...Object.keys(stats.outputs).map(name => `/${name}`)].map(name => [
            name,
            `hash:${name}`,
        ]),
    ),
});

test('keeps API navigations out of the deployed app shell fallback', async () => {
    const config = JSON.parse(await readFile(new URL('../ngsw-config.json', import.meta.url), 'utf8'));
    const { hashTable } = createManifest();
    const generator = new Generator(
        {
            list: async () => Object.keys(hashTable),
            hash: async file => hashTable[file],
        },
        '/',
    );
    const manifest = splitServiceWorkerJavascript(await generator.process(config), stats);
    const usesAppShell = url => {
        const { pathname } = new URL(url, 'https://fooddiary.example');
        const matches = entry => new RegExp(entry.regex).test(pathname);
        return (
            manifest.navigationUrls.some(entry => entry.positive && matches(entry)) &&
            !manifest.navigationUrls.some(entry => !entry.positive && matches(entry))
        );
    };

    for (const url of ['/api/oauth/authorize?response_type=code', '/api', '/api/v1/users/info']) {
        assert.equal(usesAppShell(url), false, `${url} must reach the server during a browser navigation.`);
    }
    assert.equal(usesAppShell('/meals'), true, 'Client routes must retain the offline app shell.');
    assert.equal(usesAppShell('/api-reference'), true, 'The exclusion applies to the API path segment.');
});

test('keeps recursive startup imports and the offline landing, while deferring dynamic routes', () => {
    // Arrange
    const buildStats = structuredClone(stats);
    // Act
    const startup = collectStartupJavascript(buildStats);
    // Assert
    assert.deepEqual([...startup].sort(), ['/landing-D.js', '/main-A.js', '/polyfills-E.js', '/shared-B.js']);
});

test('preserves version hashes, non-JavaScript assets and update behavior', () => {
    // Arrange
    const manifest = createManifest();
    // Act
    const result = splitServiceWorkerJavascript(manifest, stats);
    // Assert
    assert.deepEqual(result.assetGroups[1].urls, ['/private-C.js']);
    assert.equal(result.assetGroups[1].updateMode, 'prefetch');
    assert.ok(result.assetGroups[0].urls.includes('/styles.css'));
    assert.deepEqual(result.assetGroups[2], manifest.assetGroups[2]);
    assert.deepEqual(result.hashTable, manifest.hashTable);
    assert.equal(manifest.assetGroups[1].urls.length, 0);
});

test('fails the build when startup metadata or a versioned dependency is missing', () => {
    // Arrange
    const incompleteStats = structuredClone(stats);
    delete incompleteStats.outputs['shared-B.js'];
    const manifest = createManifest();
    delete manifest.hashTable['/shared-B.js'];
    // Act / Assert
    assert.throws(() => collectStartupJavascript(incompleteStats), /Missing startup JavaScript dependency/u);
    assert.throws(() => splitServiceWorkerJavascript(manifest, stats), /absent from the versioned/u);
});

test('can run twice without changing the cached application version', () => {
    // Arrange
    const first = splitServiceWorkerJavascript(createManifest(), stats);
    // Act
    const second = splitServiceWorkerJavascript(first, stats);
    // Assert
    assert.deepEqual(second, first);
});

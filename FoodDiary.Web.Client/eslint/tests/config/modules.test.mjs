import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { ESLint } from 'eslint';

import config from '../../../eslint.config.js';

const root = resolve(import.meta.dirname, '../../..');

test('each local rule has one implementation shared by all of its registrations', async () => {
    const directory = join(root, 'eslint/rules');
    const modules = new Map();
    for (const file of await readdir(directory, { recursive: true })) {
        if (!file.endsWith('.js')) continue;
        const name = basename(file, '.js');
        assert.ok(!modules.has(name), `Duplicate local rule: ${name}`);
        const implementation = await import(pathToFileURL(join(directory, file)).href);
        assert.equal(typeof implementation.default?.create, 'function', file);
        modules.set(name, implementation.default);
    }

    const registered = new Set();
    const enabled = new Set();
    for (const block of config) {
        for (const [name, rule] of Object.entries(block.plugins?.local?.rules ?? {})) {
            assert.equal(rule, modules.get(name), name);
            registered.add(name);
        }
        for (const [id, setting] of Object.entries(block.rules ?? {})) {
            const severity = Array.isArray(setting) ? setting[0] : setting;
            if (id.startsWith('local/') && severity !== 'off' && severity !== 0) enabled.add(id.slice('local/'.length));
        }
    }
    assert.deepEqual(registered, new Set(modules.keys()));
    assert.deepEqual(enabled, registered);
});

test('typed linting stays rooted in the client and Angular keeps shared syntax restrictions', async () => {
    const eslint = new ESLint({ cwd: root });
    const spec = await eslint.calculateConfigForFile('src/app/shell/app.spec.ts');
    const shared = spec.rules['no-restricted-syntax'];
    assert.equal(shared[0], 2);
    assert.ok(shared.length > 1);
    for (const file of [
        'src/app/shell/app.ts',
        'projects/fooddiary-admin/src/app/app.ts',
        'projects/fd-ui-kit/src/lib/button/fd-ui-button.ts',
    ]) {
        const { languageOptions, rules } = await eslint.calculateConfigForFile(file);
        assert.equal(languageOptions.parserOptions.tsconfigRootDir, root, file);
        assert.equal(languageOptions.parserOptions.projectService, true, file);
        const syntax = rules['no-restricted-syntax'];
        assert.deepEqual(syntax.slice(0, shared.length), shared, file);
        assert.ok(syntax.length > shared.length, file);
    }
});

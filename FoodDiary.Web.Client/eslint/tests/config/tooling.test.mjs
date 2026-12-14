import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ESLint } from 'eslint';

import { clientRoot } from '../../scopes.js';

const eslint = new ESLint({ cwd: clientRoot });

async function diagnostics(filePath, code) {
    const [result] = await eslint.lintText(code, { filePath });
    return result.messages.map(message => message.ruleId);
}

test('tooling detects missing names without leaking CommonJS or browser globals into modules', async () => {
    assert.deepEqual(await diagnostics('scripts/task.mjs', 'process.exitCode = misspelled();'), ['no-undef']);
    assert.deepEqual(await diagnostics('scripts/task.mjs', 'module.exports = document.title;'), ['no-undef', 'no-undef']);
    assert.deepEqual(await diagnostics('scripts/task.cjs', 'module.exports = process.version;'), []);
    assert.deepEqual(await diagnostics('scripts/task.browser.test.mjs', 'export const title = document.title;'), []);
    assert.deepEqual(await diagnostics('scripts/task.mjs', 'export const state = { id: 1, id: 2 };'), ['no-dupe-keys']);
    const rule = async file => (await eslint.calculateConfigForFile(file)).rules['no-undef']?.[0] ?? 0;
    assert.equal(await rule('eslint/plugins.js'), 2);
    assert.equal(await rule('src/app/app.ts'), 0);
});

test('JavaScript gets recommended checks without TypeScript syntax or duplicate unused variable reports', async () => {
    const file = 'eslint/rules/example.js';
    assert.deepEqual(await diagnostics(file, 'export const state = { id: 1, id: 2 };'), ['no-dupe-keys']);
    assert.deepEqual(await diagnostics(file, 'export class Parser { read(value) { return value; } }'), []);
    assert.deepEqual(await diagnostics(file, 'const unused = 1;'), ['@typescript-eslint/no-unused-vars']);

    const js = await eslint.calculateConfigForFile(file);
    const ts = await eslint.calculateConfigForFile('src/app/app.ts');
    for (const rule of ['@typescript-eslint/explicit-function-return-type', '@typescript-eslint/explicit-member-accessibility']) {
        assert.equal(js.rules[rule]?.[0] ?? 0, 0);
        assert.equal(ts.rules[rule][0], 2);
    }
});

test('disable directives must name a rule and explain why in templates and scripts', async () => {
    for (const file of ['scripts/task.mjs', 'scripts/task.cjs', 'src/app/example.html']) {
        const html = file.endsWith('.html');
        const source = html ? '<span>{{ $any(value) }}</span>' : 'missing();';
        const rule = html ? '@angular-eslint/template/no-any' : 'no-undef';
        const disable = detail => (html ? `<!-- eslint-disable ${detail} -->\n${source}` : `/* eslint-disable ${detail} */\n${source}`);
        assert.deepEqual(await diagnostics(file, disable('-- Test fixture.')), ['eslint-comments/no-unlimited-disable'], file);
        assert.deepEqual(await diagnostics(file, disable(rule)), ['eslint-comments/require-description'], file);
        assert.deepEqual(await diagnostics(file, disable(`${rule} -- Test fixture.`)), [], file);
    }
});

test('unused disables are errors in every linted language', async () => {
    for (const file of ['src/app/app.ts', 'eslint/plugins.js', 'scripts/task.mjs', 'scripts/task.cjs', 'src/app/app.html']) {
        const config = await eslint.calculateConfigForFile(file);
        assert.equal(config.linterOptions.reportUnusedDisableDirectives, 2, file);
    }
    const [result] = await eslint.lintText('/* eslint-disable no-undef -- Test fixture. */\nexport const valid = true;', {
        filePath: 'scripts/task.mjs',
    });
    assert.equal(result.errorCount, 1);
    assert.match(result.messages[0].message, /Unused eslint-disable directive/);
});

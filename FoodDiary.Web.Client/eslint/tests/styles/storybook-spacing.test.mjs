import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';

import stylelint from 'stylelint';

const kit = resolve(import.meta.dirname, '../../../projects/fd-ui-kit/src/lib');
const hint = 'hint/fd-ui-hint.stories.ts';
const rule = 'food-diary/storybook-spacing';

test('Storybook spacing roles and gap utilities resolve in the shared stylesheets', async () => {
    const styles = resolve(import.meta.dirname, '../../../src/styles');
    const tokens = await readFile(resolve(styles, 'design-tokens.scss'), 'utf8');
    const utilities = await readFile(resolve(styles, 'utilities.scss'), 'utf8');
    const defined = new Set([
        ...Array.from(tokens.matchAll(/(--fd-space-[\w-]+)\s*:/g), ([, name]) => name),
        ...Array.from(utilities.matchAll(/^\.(fd-gap-[\w-]+)\s*\{/gm), ([, name]) => name),
    ]);
    for (const file of await readdir(kit, { recursive: true })) {
        if (!/\.stories\.(?:ts|html|scss)$/.test(file) && file !== 'storybook-docs.scss') {
            continue;
        }
        const source = await readFile(resolve(kit, file), 'utf8');
        for (const [name] of source.matchAll(/(?:\bfd-gap-|--fd-space-)[\w-]+/g)) {
            assert.ok(defined.has(name), `${file} references unknown spacing name ${name}`);
        }
    }
});

async function lint(file, code, fix = false) {
    const { results, code: output } = await stylelint.lint({ codeFilename: resolve(kit, file), code, fix });
    const [result] = results;
    assert.equal(result.ignored, undefined);
    return { warnings: result.warnings, output };
}

test('Storybook checks both utility classes and CSS values at their original template positions', async () => {
    const template = '<div class="fd-gap-md" style="gap: var(--fd-space-xs)"></div>';
    for (const [file, source] of [
        ['table/example.stories.html', template],
        ['button/example.stories.ts', 'export const Example = {\n    template: `' + template + '`,\n};\n'],
    ]) {
        const { warnings, output } = await lint(file, source, true);
        assert.equal(output, source);
        const line = source.endsWith('\n') ? 2 : 1;
        const text = source.split('\n')[line - 1];
        assert.deepEqual(
            warnings.map(issue => [issue.rule, issue.line, issue.column]),
            ['fd-gap-md', '--fd-space-xs'].map(token => [rule, line, text.indexOf(token) + 1]),
        );
        const valid = source.replace('fd-gap-md', 'fd-gap-card-group').replace('--fd-space-xs', '--fd-space-card-item-gap');
        assert.deepEqual((await lint(file, valid)).warnings, []);
    }
});

test('Only existing hint examples can reserve their exact overlay clearance', async () => {
    const actual = await readFile(resolve(kit, hint), 'utf8');
    const padding = 'padding: calc(var(--fd-space-xxl) + var(--fd-space-lg));';
    assert.deepEqual((await lint(hint, actual)).warnings, []);
    const other = await lint('button/example.stories.ts', actual);
    assert.equal(other.warnings.filter(issue => issue.rule === rule).length, 16);
    for (const [changed, count] of [
        [actual.replace('export const Default:', 'export const Extra:'), 2],
        [actual.replace(padding, padding + padding), 2],
        [actual.replace(padding, 'padding: var(--fd-space-sm);'), 1],
        [actual.replace(padding, padding + 'gap:var(--fd-space-md);'), 1],
    ]) {
        const { warnings } = await lint(hint, changed);
        assert.equal(warnings.filter(issue => issue.rule === rule).length, count);
    }
});

test('Shared Storybook styles reject primitive spacing, including values inside calculations', async () => {
    const file = 'storybook-docs.scss';
    const style = '.docs { height: calc(var(--fd-space-md) * 2); }';
    const { warnings } = await lint(file, style);
    assert.ok(warnings.some(issue => issue.rule === 'declaration-property-value-disallowed-list'));
    assert.deepEqual((await lint(file, style.replace('--fd-space-md', '--fd-space-page-card-gap'))).warnings, []);
});

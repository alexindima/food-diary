import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import stylelint from 'stylelint';

import { ruleName } from '../../../stylelint-rules/design-token-values.js';

const app = resolve(import.meta.dirname, '../../../src/app');
const inputBar = join(app, 'components/shared/ai-input-bar');

async function lintSpacing(codeFilename, declarations) {
    const result = await stylelint.lint({
        code: `.entry {\n${declarations}\n}`,
        codeFilename,
    });
    return result.results[0].warnings.filter(warning => warning.rule === ruleName);
}

for (const file of ['ai-input-bar', 'ai-input-action-bar']) {
    const filename = join(inputBar, `${file}.scss`);
    test(`${file} accepts themed spacing, resets and the shared border offset`, async () => {
        const declarations = [
            'gap: var(--fd-space-meal-entry-inset);',
            'padding: 0 var(--fd-space-card-inset-x);',
            'margin-inline: auto;',
            'margin-block-end: inherit;',
            'margin-top: calc(0px - var(--fd-border-width));',
            '--fd-button-padding-x: 0;',
            '--fd-inline-alert-padding: var(--fd-space-card-inset-y) var(--fd-space-meal-entry-inset);',
            'width: calc(2 * var(--ai-input-control-size) + var(--fd-space-meal-entry-inset));',
        ];
        assert.deepEqual(await lintSpacing(filename, declarations.join('\n')), []);
    });

    test(`${file} rejects hardcoded, mixed and generic spacing, including component overrides`, async () => {
        const declarations = [
            'row-gap: var(--fd-space-sm);',
            'column-gap: 6px;',
            'padding: 0 8px;',
            'padding-block-end: calc(var(--fd-space-meal-entry-inset) + 2px);',
            'margin-inline-start: -0.25rem;',
            'margin: var(--fd-space-card-inset-x) var(--fd-space-xs);',
            '--fd-button-text-padding-x: 5px;',
            '--fd-button-gap: var(--ai-input-action-gap);',
            '--fd-inline-alert-padding: 0 var(--fd-space-xxs);',
            '--fd-space-meal-entry-inset: 6px;',
        ];
        const warnings = await lintSpacing(filename, declarations.join('\n'));
        assert.deepEqual(
            warnings.map(warning => warning.line),
            declarations.map((_, index) => index + 2),
        );
    });
}

for (const { directory, recursive } of [
    { directory: 'components/shared/day-nutrition-summary', recursive: true },
    { directory: 'features/dashboard/pages/dashboard-sections/dashboard-summary-block', recursive: false },
]) {
    const root = join(app, directory);
    for (const file of await readdir(root, { recursive })) {
        const filename = join(root, file);
        if (file.endsWith('.scss')) {
            test(`${file} requires day-summary or card spacing tokens`, async () => {
                const allowed = [
                    'row-gap: var(--fd-space-day-summary-chart-row-gap);',
                    'padding: 0 var(--fd-space-card-padding-x);',
                    'margin-inline: auto;',
                ];
                const rejected = [
                    'column-gap: 4%;',
                    'padding-block: var(--fd-space-sm);',
                    'gap: var(--fd-space-day-summary-chart-row-gap) var(--fd-space-meal-entry-inset);',
                    '--pulse-gap: calc(var(--fd-space-xxs) + var(--fd-space-micro));',
                ];
                const warnings = await lintSpacing(filename, [...allowed, ...rejected].join('\n'));
                assert.deepEqual(
                    warnings.map(warning => warning.line),
                    rejected.map((_, index) => allowed.length + index + 2),
                );
            });
        } else if (file.endsWith('.html')) {
            test(`${file} keeps primitive spacing utilities out of day summary templates`, async () => {
                const template = await readFile(filename, 'utf8');
                assert.doesNotMatch(template, /(?:\bfd-gap-|--fd-space-)(?:micro|xxs|xs|sm|md|lg|xl|xxl)\b/);
            });
        }
    }
}

test('unrelated components retain the standard spacing rule', async () => {
    const warnings = await lintSpacing(join(inputBar, 'ai-photo-result/ai-photo-result.scss'), 'gap: var(--fd-space-sm);\npadding: 8px;');
    assert.deepEqual(
        warnings.map(warning => warning.line),
        [3],
    );
});

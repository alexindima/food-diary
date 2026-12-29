import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import stylelint from 'stylelint';

import { ruleName } from '../../../stylelint-rules/design-token-values.js';

async function lintSpacing(file, declarations) {
    const result = await stylelint.lint({
        code: `.entry {\n${declarations}\n}`,
        codeFilename: resolve(import.meta.dirname, `../../../src/app/components/shared/ai-input-bar/${file}.scss`),
    });
    return result.results[0].warnings.filter(warning => warning.rule === ruleName);
}

for (const file of ['ai-input-bar', 'ai-input-action-bar']) {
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
        assert.deepEqual(await lintSpacing(file, declarations.join('\n')), []);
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
        const warnings = await lintSpacing(file, declarations.join('\n'));
        assert.deepEqual(
            warnings.map(warning => warning.line),
            declarations.map((_, index) => index + 2),
        );
    });
}

test('unrelated components retain the standard spacing rule', async () => {
    const warnings = await lintSpacing('ai-photo-result/ai-photo-result', 'gap: var(--fd-space-sm);\npadding: 8px;');
    assert.deepEqual(
        warnings.map(warning => warning.line),
        [3],
    );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

import parser from '@angular-eslint/template-parser';
import { ESLint, Linter } from 'eslint';

import rule from '../../rules/templates/dashboard-block-loading.js';

const bindings = '[state]="state()" [loadingTemplate]="loading"';
const card = '<fd-hydration-card [isLoading]="saving()" />';
const ready = `<ng-template>${card}</ng-template>`;

function check(inputs, body, expected = []) {
    const template = `<ng-template #loading><fd-hydration-skeleton /></ng-template>
<fd-dashboard-block ${inputs}>
    ${body}
</fd-dashboard-block>`;
    const config = {
        files: ['**/*.html'],
        languageOptions: { parser },
        plugins: { local: { rules: { block: rule } } },
        rules: { 'local/block': 'error' },
    };
    const diagnostics = new Linter().verify(template, [config], { filename: 'probe.html' });
    assert.deepEqual(
        diagnostics.map(message => {
            assert.equal(message.ruleId, 'local/block', message.message);
            return [message.messageId, message.line, message.column];
        }),
        expected,
        template,
    );
}

test('enables dashboard block loading checks on feature templates', async () => {
    const file = 'src/app/features/dashboard/pages/dashboard-sections/dashboard-hydration-block/dashboard-hydration-block.html';
    const config = await new ESLint().calculateConfigForFile(file);
    assert.equal(config.rules['local/dashboard-block-loading'][0], 2);
});

test('requires both the block state and the feature skeleton to be bound', () => {
    check(bindings, ready);
    for (const inputs of [
        '[state]="state()"',
        '[state]="state()" loadingTemplate="loading"',
        '[state]="state()" [loadingTemplate]="null"',
        '[state]="state()" [attr.loadingTemplate]="loading"',
        '[loadingTemplate]="loading"',
        '[loadingTemplate]="loading" state="{{state()}}"',
    ]) {
        check(inputs, ready, [['missingBinding', 2, 1]]);
    }
});

test('rejects parallel loading indicators on the block while allowing card-local state', () => {
    for (const attribute of [
        'initialLoading',
        '[initialLoading]="first()"',
        '[isLoading]="busy()"',
        'loading="idle"',
        '[attr.aria-busy]="busy()"',
    ]) {
        check(`${bindings}\n${attribute}`, ready, [['competingState', 3, 1]]);
    }
});

test('accepts branches inside the template but never eager siblings, wrappers or multiple bodies', () => {
    check(bindings, `<!-- lazy body --><ng-template>@if (show()) { ${card} }</ng-template>`);
    for (const body of [
        '',
        card,
        '<ng-template />',
        `${ready}${ready}`,
        `${card}${ready}`,
        `@if (show()) { ${ready} }`,
        `<section>${ready}</section>`,
    ]) {
        check(bindings, body, [['lazyBody', 2, 1]]);
    }
});

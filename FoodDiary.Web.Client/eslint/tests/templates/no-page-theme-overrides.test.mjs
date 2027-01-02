import assert from 'node:assert/strict';
import { test } from 'node:test';

import parser from '@angular-eslint/template-parser';
import { ESLint, Linter } from 'eslint';

import rule from '../../rules/templates/no-page-theme-overrides.js';

const client = 'src/app/features/meals/pages/list/meal-list.html';
const admin = 'projects/fooddiary-admin/src/app/features/admin-users/pages/admin-users.html';

function lint(filename, template) {
    const config = {
        files: ['**/*.html'],
        languageOptions: { parser },
        plugins: { local: { rules: { probe: rule } } },
        rules: { 'local/probe': 'error' },
    };
    return new Linter().verify(template, [config], { filename }).map(message => {
        assert.equal(message.ruleId, 'local/probe', message.message);
        return [message.messageId, message.line, message.column];
    });
}

test('both applications check inline theme and button overrides on routed templates', async () => {
    const eslint = new ESLint();
    const template = [
        '<div [style.--fd-radius-card]="radius()"></div>',
        '<div [style.--fd-space-card-content-gap.px]="gap()"></div>',
        `<div [style]="{ '--fd-layout-page-horizontal-padding': gap() }"></div>`,
        `<div [ngStyle]="{ '--fd-color-primary-500': color() }"></div>`,
        '<div style="--fd-text-caption-size: 2rem"></div>',
        `<div [attr.style]="compact() ? '--fd-space-card-compact-gap: 1px' : null"></div>`,
        '<fd-ui-button [style.--fd-button-secondary-outline-text-default]="color()" />',
        '<fd-ui-button [style.--fd-button-secondary-text-default]="color()" />',
        '<div [style.--chart-width.px]="width()" [style.min-width.px]="width()"></div>',
    ].join('\n');
    for (const file of [client, admin]) {
        const config = await eslint.calculateConfigForFile(file);
        assert.equal(config.rules['local/no-page-theme-overrides'][0], 2, file);
        assert.deepEqual(lint(file, template), [
            ['theme', 1, 6],
            ['theme', 2, 6],
            ['theme', 3, 6],
            ['theme', 4, 6],
            ['theme', 5, 6],
            ['theme', 6, 6],
            ['button', 7, 15],
        ]);
    }
});

test('static, lazy and shared page templates inherit the theme, including newly added files', () => {
    const template = '<div [style.--fd-radius-card]="value()"></div>';
    for (const file of [
        'src/app/features/profile/pages/user-manage/user-manage.html',
        'src/app/features/products/components/list/product-list-base/product-list-base.html',
        'src/app/features/sample/pages/new/new.html',
        'projects/fooddiary-admin/src/app/features/sample/pages/overview.html',
    ]) {
        assert.deepEqual(lint(file, template), [['theme', 1, 6]], file);
    }
    for (const file of [
        'src/app/features/cycle-tracking/pages/cycle-history-card/cycle-history-card.html',
        'projects/fooddiary-admin/src/app/features/admin-users/pages/admin-users-table.html',
        'projects/fd-ui-kit/src/lib/card/fd-ui-card.html',
    ]) {
        assert.deepEqual(lint(file, template), [], file);
    }
});

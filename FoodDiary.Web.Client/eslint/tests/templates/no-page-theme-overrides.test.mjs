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

test('nested views validate literal style names and references without applying the page density rule', async () => {
    const eslint = new ESLint();
    const template = [
        '<div [style.--fd-button-secondary-text-hover]="color()"></div>',
        '<div style="--fd-icon-color: currentcolor"></div>',
        `<div [ngStyle]="{ '--fd-segmented-toggle-gap': gap() }"></div>`,
        `<div [style.font-size]="'var(--fd-text-page-title-size)'"></div>`,
        '<div style="color: var(--fd-button-secondary-text-text-active)"></div>',
        '<div [style.--fd-radius-card]="radius()"></div>',
        '<div [style.--fd-fasting-day-progress]="progress()"></div>',
        '<fd-ui-button [style.--fd-button-text-hover]="color()" />',
        '<span [title]="\'var(--fd-text-page-title-size)\'"></span>',
    ].join('\n');
    for (const file of [
        'src/app/components/shared/ai-input-bar/ai-input-bar.html',
        'src/app/features/cycle-tracking/pages/cycle-history-card/cycle-history-card.html',
        'projects/fooddiary-admin/src/app/features/admin-users/pages/admin-users-table.html',
    ]) {
        const config = await eslint.calculateConfigForFile(file);
        assert.equal(config.rules['local/no-page-theme-overrides'][0], 2, file);
        assert.deepEqual(
            lint(file, template),
            [
                ['button', 1, 6],
                ['unused', 2, 6],
                ['unused', 3, 6],
                ['unused', 4, 6],
                ['unused', 5, 6],
            ],
            file,
        );
    }
    assert.deepEqual(lint('projects/fd-ui-kit/src/lib/button/fd-ui-button.html', template), []);
});

test('secondary text actions reject the solid palette only for explicit variant and fill', () => {
    const button = (inputs, property) => `<fd-ui-button [style.--fd-button-${property}]="value()" ${inputs} />`;
    const text = 'variant="secondary" fill="text"';
    const template = [
        button(text, 'secondary-background-hover'),
        button(`[variant]="'secondary'" [fill]="'text'"`, 'secondary-text-default'),
        button(text, 'secondary-text-background-active'),
        button(text, 'secondary-text-text-default'),
        button(text, 'text-hover'),
        button('variant="secondary" fill="outline"', 'secondary-background-hover'),
        button('variant="secondary" [fill]="fill()"', 'secondary-background-hover'),
    ].join('\n');
    assert.deepEqual(lint(client, template), [
        ['palette', 1, 15],
        ['palette', 2, 15],
    ]);
});

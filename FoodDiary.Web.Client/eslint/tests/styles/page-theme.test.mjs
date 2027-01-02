import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import stylelint from 'stylelint';

import { ruleName as presetRule } from '../../../stylelint-rules/no-button-preset-copy.js';
import { ruleName } from '../../../stylelint-rules/no-page-theme-overrides.js';
import { clientRoot } from '../../scopes.js';

async function lint(file, code) {
    const result = await stylelint.lint({ code, codeFilename: resolve(clientRoot, file) });
    return result.results[0].warnings
        .filter(item => item.rule !== 'selector-pseudo-element-no-unknown')
        .sort((a, b) => a.line - b.line)
        .map(item => [item.rule, item.line]);
}

test('page styles consume theme tokens, allow component APIs and reject private selectors', async () => {
    const code = [
        '.page { --fd-radius-card: var(--fd-radius-xl); }',
        '@media (max-width: 768px) { .page { --fd-space-card-content-gap: 0; } }',
        'fd-ui-segmented-toggle { --fd-size-control-sm: var(--fd-size-control-md); }',
        '.favorite { --fd-button-secondary-outline-text-default: var(--fd-color-amber-600); }',
        '.mini { --fd-button-padding-xx: 0; }',
        '.content { --fd-layout-page-horizontal-padding: 0; }',
        '.heading { .fd-page-header { align-items: start; } }',
        '::ng-deep .panel { display: grid; }',
        '.wide { width: 100% !important; }',
        '.grid { display: grid; gap: var(--fd-space-card-content-gap); }',
        'fd-page-header { --fd-page-header-actions-width: 100%; }',
        'fd-ui-button { --fd-button-secondary-text-default: var(--fd-color-amber-600); }',
        '.toolbar { --fd-button-secondary-text-text-default: var(--fd-color-primary-700); }',
        '.banner { background: linear-gradient(var(--fd-bg-card-surface), transparent); }',
    ].join('\n');
    for (const file of [
        'src/app/features/meals/pages/list/meal-list.scss',
        'src/app/features/dashboard/pages/dashboard.scss',
        'projects/fooddiary-admin/src/app/features/admin-users/pages/admin-users.scss',
        'projects/fooddiary-admin/src/app/shared/admin-records.scss',
        'src/app/features/products/components/list/product-list-base/product-list-base.scss',
        'src/app/features/example/pages/_new-layout.scss',
        'projects/fooddiary-admin/src/app/features/example/pages/example.scss',
    ]) {
        assert.deepEqual(
            await lint(file, code),
            [
                [ruleName, 1],
                [ruleName, 2],
                [ruleName, 3],
                [ruleName, 4],
                [ruleName, 5],
                ['property-disallowed-list', 6],
                ['selector-disallowed-list', 7],
                ['selector-disallowed-list', 8],
                ['declaration-no-important', 9],
            ],
            file,
        );
    }
});

test('theme owners, nested components and explicit shell exceptions remain independent', async () => {
    const root = '.widget { --fd-space-card-content-gap: var(--fd-space-card-inline-gap); }';
    for (const file of [
        'projects/fd-ui-kit/src/lib/card/fd-ui-card.scss',
        'src/app/features/cycle-tracking/pages/cycle-history-card/cycle-history-card.scss',
        'projects/fooddiary-admin/src/app/features/admin-users/pages/admin-users-table.scss',
    ]) {
        assert.deepEqual(await lint(file, root), [], file);
    }
    for (const [file, property] of [
        ['src/app/features/recipes/pages/public-detail/_detail-guest.scss', '--fd-layout-page-horizontal-padding'],
        ['src/app/features/recipes/pages/public-catalog/_catalog-guest.scss', '--fd-page-container-padding'],
        ['src/app/features/dashboard/pages/_dashboard-shell.scss', '--fd-space-card-padding-x'],
        ['src/app/features/lessons/pages/detail/_lesson-reader-layout.scss', '--fd-bg-card-surface'],
        ['src/app/features/cycle-tracking/pages/cycle-calendar-card/_layout.scss', '--fd-space-card-content-gap'],
    ]) {
        assert.deepEqual(await lint(file, `.example { ${property}: inherit; }\n.panel { --fd-radius-card: 0; }`), [[ruleName, 2]], file);
    }
});

const nested = [
    'src/app/components/shared/ai-input-bar/ai-input-bar.scss',
    'src/app/features/auth/components/auth/auth.scss',
    'projects/fooddiary-admin/src/app/features/admin-users/pages/admin-users-table.scss',
];

test('component styles reject unused hooks, missing reads and unsupported deep selectors', async () => {
    const code = [
        '.chip { --fd-icon-color: currentcolor; }',
        '.tabs { --fd-segmented-toggle-gap: 0; }',
        '.action { --fd-button-secondary-text-hover: currentcolor; }',
        '.active { --fd-button-secondary-text-text-active: currentcolor; }',
        '.hint fd-ui-icon { font-size: var(--fd-text-page-title-size); }',
        '.link { :deep(.fd-ui-button__label) { display: inline-flex; } }',
        '.remove { --fd-button-text-hover: var(--fd-color-danger); }',
        '.caption { font-size: var(--fd-text-page-title-mobile-size); }',
        '.icon { --fd-icon-size: var(--fd-size-icon-sm); }',
        '.inline { --fd-button-inline-hover-color: var(--fd-color-text-strong); }',
    ].join('\n');
    for (const file of nested) {
        assert.deepEqual(
            await lint(file, code),
            [
                [ruleName, 1],
                [ruleName, 2],
                [ruleName, 3],
                [ruleName, 4],
                [ruleName, 5],
                ['selector-pseudo-class-no-unknown', 6],
            ],
            file,
        );
    }
});

test('shared appearances own the complete thumbnail, remove icon and inline action presets', async () => {
    const code = [
        '.photo { --fd-button-height: 100%; --fd-button-height-explicit: 100%; --fd-button-width: 100%; --fd-button-min-width: 0; --fd-button-padding-x: 0; --fd-button-transform-hover: none; --fd-button-transform-active: none; }',
        '.remove { --fd-button-background-hover: transparent; --fd-button-background-active: transparent; --fd-button-border-default: transparent; --fd-button-text-hover: var(--fd-color-danger); --fd-button-text-active: var(--fd-color-danger); --fd-button-shadow-hover: var(--fd-shadow-none); }',
        '.link { --fd-button-text-padding-x: 0; --fd-button-secondary-text-background-default: transparent; --fd-button-secondary-text-background-hover: transparent; --fd-button-secondary-text-background-active: transparent; --fd-button-secondary-text-border-default: transparent; --fd-button-shadow-default: var(--fd-shadow-none); }',
        '.details { --fd-button-height: 100%; --fd-button-height-explicit: 100%; --fd-button-width: 100%; --fd-button-min-width: 0; --fd-button-padding-x: 0; .aux { --fd-button-transform-hover: none; --fd-button-transform-active: none; } }',
        '.saved { --fd-button-secondary-text-background-hover: transparent; --fd-button-secondary-text-background-active: transparent; }',
    ].join('\n');
    for (const file of nested) {
        assert.deepEqual(
            await lint(file, code),
            [
                [presetRule, 1],
                [presetRule, 2],
                [presetRule, 3],
            ],
            file,
        );
    }
    assert.deepEqual(await lint('projects/fd-ui-kit/src/lib/button/fd-ui-button.scss', code), []);
});

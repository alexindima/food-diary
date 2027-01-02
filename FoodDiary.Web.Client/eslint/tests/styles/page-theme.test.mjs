import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import stylelint from 'stylelint';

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

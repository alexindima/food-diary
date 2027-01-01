import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { parse } from 'postcss-scss';
import stylelint from 'stylelint';

import { ruleName } from '../../../stylelint-rules/design-token-values.js';

const app = resolve(import.meta.dirname, '../../../src/app');
const admin = join(app, '../../projects/fooddiary-admin/src');
const kit = join(app, '../../projects/fd-ui-kit/src/lib');
const inputBar = join(app, 'components/shared/ai-input-bar');
const mealResultDirectories = [
    'components/shared/ai-input-bar/ai-photo-result',
    'components/shared/meal-details-fields',
    'components/shared/meal-satiety-fields',
];
const compositeCards = ['entity-card', 'media-card'];
const sharedSpacingComponents = [
    'ai-consent-dialog',
    'app-update-notice',
    'barcode-scanner',
    'confirm-delete-dialog',
    'error-state',
    'health-consent-dialog',
    'marketing-consent',
    'notifications-dialog',
    'pwa-install-actions',
    'pwa-install-banner',
    'pwa-install-card',
    'skeleton',
    'skeleton-card',
    'unsaved-changes-dialog',
];
const setupCard = join(app, 'features/dashboard/components/dashboard-setup-card/dashboard-setup-card');
const profile = join(app, 'features/profile/pages/user-manage-sections');
const labelDialog = join(app, 'features/products/dialogs/product-ai-recognition-dialog');
const labelStyles = join(labelDialog, 'product-ai-recognition-dialog.scss');
const utilities = await readFile(join(app, '../styles/utilities.scss'), 'utf8');
const gapUtilities = new Set(Array.from(utilities.matchAll(/^\.(fd-gap-[\w-]+)\s*\{/gm), ([, name]) => name));
const tokens = await readFile(join(app, '../styles/design-tokens.scss'), 'utf8');
const cardSpacing = new Set(Array.from(tokens.matchAll(/(--fd-space-card-[\w-]+):/g), ([, name]) => name));
const primitiveSpacing = /(?:\bfd-gap-|--fd-space-)(?:micro|2xs|xxs|xs|sm|md|lg|xl|xxl)\b/;

async function lintSpacing(codeFilename, declarations, rule = ruleName) {
    const result = await stylelint.lint({
        code: `.entry {\n${declarations}\n}`,
        codeFilename,
    });
    return result.results[0].warnings.filter(warning => warning.rule === rule);
}

async function checkTemplateSpacing(filename) {
    const template = await readFile(filename, 'utf8');
    assert.doesNotMatch(template, primitiveSpacing, filename);
    for (const [name] of template.matchAll(/\bfd-gap-[\w-]+/g)) {
        assert.ok(gapUtilities.has(name), `${filename} uses an undefined spacing utility: ${name}`);
    }
    return template;
}

async function checkPageContainer(filename) {
    const template = await checkTemplateSpacing(filename);
    assert.match(template, /\bfdPageContainer\b/, filename);
    return template;
}

async function checkSpacingCases(filename, allowed, rejected, rule = ruleName) {
    const warnings = await lintSpacing(filename, [...allowed, ...rejected].join('\n'), rule);
    assert.deepEqual(
        warnings.map(warning => warning.line),
        rejected.map((_, index) => allowed.length + index + 2),
        filename,
    );
}

test('app styles consume the shared page spacing without redefining it', async () => {
    const allowed = [
        'gap: var(--fd-space-page-card-gap);',
        'padding: var(--fd-page-container-padding);',
        '--fd-page-header-actions-width: 100%;',
    ];
    const rejected = [
        '--fd-page-container-padding: 0;',
        '--fd-layout-page-section-spacing: var(--fd-space-page-card-gap);',
        '--fd-layout-page-horizontal-padding: 0;',
        '--fd-layout-page-vertical-padding: 0;',
        '--fd-layout-page-content-max-width: 100%;',
        '--fd-page-header-gap: var(--fd-space-page-card-gap);',
        '--fd-page-body-gap: 0;',
        '--fd-space-page-card-gap: var(--fd-space-card-item-gap);',
        '--fd-space-phone-page-card-gap: 0;',
        '--fd-space-page-section-gap: 0;',
        '--fd-space-page-header-gap: 0;',
        '--fd-space-page-body-bottom-padding: 0;',
        '--fd-space-phone-card-inset: 0;',
        'float: left;',
    ];
    const rule = 'property-disallowed-list';
    for (const file of [
        'features/goals/pages/goals-page.scss',
        'features/recipes/pages/public-catalog/public-catalog.scss',
        'components/shared/measurement-history/_layout.scss',
    ]) {
        await checkSpacingCases(join(app, file), allowed, rejected, rule);
    }
    await checkSpacingCases(
        join(app, 'components/shared/nutrition-editor/nutrition-editor.scss'),
        allowed,
        [...rejected, '--fd-space-xs: 0;'],
        rule,
    );
    await checkSpacingCases(join(app, '../styles.scss'), rejected.slice(0, -1), ['float: left;'], rule);
});

test('the shell, wide recipe editor and guest layouts may override only their own page settings', async () => {
    const gutter = '--fd-layout-page-horizontal-padding: 0;';
    const width = '--fd-layout-page-content-max-width: 100%;';
    const section = '--fd-layout-page-section-spacing: 0;';
    const padding = '--fd-page-container-padding: 0;';
    const header = '--fd-page-header-gap: 0;';
    const pageGap = '--fd-space-page-card-gap: 0;';
    const rule = 'property-disallowed-list';
    const recipes = join(app, 'features/recipes');
    await checkSpacingCases(join(app, 'shell/app.scss'), [gutter], [width, section, padding, header, pageGap], rule);
    await checkSpacingCases(
        join(recipes, 'components/manage/recipe-manage/recipe-manage.scss'),
        [width],
        [gutter, section, padding, header, pageGap],
        rule,
    );
    await checkSpacingCases(
        join(recipes, 'pages/public-detail/_detail-guest.scss'),
        [gutter, section],
        [width, padding, header, pageGap],
        rule,
    );
    await checkSpacingCases(
        join(recipes, 'pages/public-catalog/_catalog-guest.scss'),
        [width, gutter, section, padding, header],
        [pageGap],
        rule,
    );
});

test('admin templates and Angular hosts use shared spacing utilities', async () => {
    for (const file of await readdir(admin, { recursive: true })) {
        if (!/\.(?:html|ts)$/.test(file) || /\.(?:spec|test|stories|mock|d)\./.test(file)) {
            continue;
        }
        if (!/(?:^|[\\/])(?:sdk|generated|testing|tests|fixtures|eslint)[\\/]/.test(file)) {
            await checkTemplateSpacing(join(admin, file));
        }
    }
});

test('admin spacing rules preserve the billing overlay and global viewport exceptions', async () => {
    const rule = 'declaration-property-value-disallowed-list';
    const allowed = [
        '--fd-space-card-content-gap: var(--fd-space-card-section-gap);',
        'padding: var(--fd-space-card-inline-gap) var(--fd-space-card-group-gap);',
        'width: min(520px, calc(100dvw - 2 * var(--fd-space-md)));',
        'inset-block-start: var(--fd-space-xs);',
    ];
    const rejected = [
        'padding-block: calc(2 * var(--fd-space-sm));',
        'column-gap: var(--fd-space-xxs);',
        'margin-inline-start: calc(-1 * var(--fd-space-xs));',
        '--fd-space-card-content-gap: var(--fd-space-sm);',
        '--fd-space-card-padding-x: var(--fd-space-sm);',
        'color: #fff;',
        'padding: var(--fd-space-card-item-gap, 4px);',
    ];
    const fixed = 'position: fixed;';
    const viewport = ['width: 100vw;', 'height: 100vh;'];
    const users = join(admin, 'app/features/admin-users/pages/admin-users.scss');
    const billing = join(admin, 'app/features/admin-billing/pages/admin-billing.scss');
    await checkSpacingCases(users, allowed, [...rejected, fixed, ...viewport], rule);
    await checkSpacingCases(billing, [...allowed, fixed], [...rejected, ...viewport], rule);
    await checkSpacingCases(join(admin, 'styles.scss'), [...allowed, fixed, ...viewport], rejected, rule);
});

test('active meal diary templates and Angular hosts use shared spacing utilities', async () => {
    for (const directory of ['features/meals', 'features/meal-plans/components/diary-plan', 'components/shared/meal-card']) {
        const root = join(app, directory);
        for (const file of await readdir(root, { recursive: true })) {
            const filename = join(root, file);
            if (/\.(?:html|ts)$/.test(file) && !/\.(?:spec|stories)\./.test(file)) {
                await checkTemplateSpacing(filename);
            }
        }
    }
});

test('meal diary spacing covers shared cards and nested overrides while preserving drawer geometry', async () => {
    const rule = 'declaration-property-value-disallowed-list';
    const allowed = [
        'gap: var(--fd-space-card-group-gap);',
        'margin-top: calc(-1 * var(--fd-space-card-inline-gap));',
        '--fd-space-control-segment-padding-x: var(--fd-space-card-item-gap);',
        '--diary-macro-height: calc(2rem + var(--fd-size-progress-height-md));',
    ];
    const rejected = [
        'gap: var(--fd-space-xs);',
        'padding: var(--fd-space-card-section-gap) var(--fd-space-md);',
        '--draft-undo-gap: var(--fd-space-xxs);',
        '--nutrient-badges-help-margin-block: var(--fd-space-sm);',
        '--fd-space-control-segment-padding-x: var(--fd-space-xxs);',
        '--media-card-mobile-row-gap: var(--fd-space-sm);',
        'width: 100vw;',
        'height: 100vh;',
        'color: #fff;',
    ];
    const fixed = 'position: fixed;';
    for (const file of [
        'components/shared/meal-card/meal-card.scss',
        'features/meal-plans/components/diary-plan/diary-plan-item.scss',
        'features/meals/pages/list/meal-list-sections/meal-list-content/_meal-list-section.scss',
        'features/meals/components/quick-meal-drawer/quick-meal-panel.scss',
    ]) {
        await checkSpacingCases(join(app, file), allowed, [...rejected, fixed], rule);
    }
    const drawer = join(app, 'features/meals/components/quick-meal-drawer/quick-meal-drawer.scss');
    await checkSpacingCases(drawer, [...allowed, fixed], rejected, rule);
    const sidebar = join(app, 'features/meals/components/manage/meal-nutrition-sidebar/meal-nutrition-sidebar.scss');
    await checkSpacingCases(
        sidebar,
        ['scroll-margin-block-start: calc(var(--fd-page-header-height) + var(--fd-space-md));'],
        rejected,
        rule,
    );
});

test('UI kit templates and Angular hosts use defined, non-primitive spacing utilities', async () => {
    for (const file of await readdir(kit, { recursive: true })) {
        if (/\.(?:html|ts)$/.test(file) && !/\.(?:spec|stories)\./.test(file)) {
            await checkTemplateSpacing(join(kit, file));
        }
    }
});

test('shared controls, tour and global styles reject primitive spacing while keeping local axis and animation geometry', async () => {
    const rule = 'declaration-property-value-disallowed-list';
    const controls = (await readdir(kit, { recursive: true })).filter(file => file.endsWith('.scss') && file !== 'colors.scss');
    const styles = ['data-tables', 'notices', 'overlays', 'pills', 'progress', 'summary-surfaces', 'typography'];
    const allowed = [
        'gap: var(--fd-space-card-section-gap);',
        'margin-block: calc(-1 * var(--fd-space-card-tight-gap)) 0;',
        '--fd-button-padding-x: var(--fd-space-card-item-gap);',
        'padding-inline: max(14px, var(--fd-space-card-section-gap));',
        'transform: translateY(var(--fd-space-card-item-gap));',
        'height: calc(var(--fd-size-control-xs) + var(--fd-space-card-section-gap));',
        '--fd-line-chart-y-axis-gap: var(--fd-space-card-section-gap);',
    ];
    const rejected = [
        'gap: var(--fd-space-xs);',
        'column-gap: var(--fd-space-2xs);',
        'row-gap: var(--fd-space-xxs);',
        'padding-inline-end: max(14px, var(--fd-space-sm));',
        'margin-block-start: calc(-1 * var(--fd-space-micro));',
        'margin: var(--fd-space-xl) 0 auto;',
        '--fd-button-padding-x: calc(var(--fd-space-md) / 2);',
        '--fd-nutrient-label-text-gap: var(--fd-space-lg);',
        '--fd-line-chart-y-axis-gap: var(--fd-space-sm);',
        'gap: var(--fd-space-xs) var(--fd-space-card-group-gap);',
        '--dialog-margin: var(--fd-space-xxl);',
        'padding: var(--fd-space-card-item-gap, 4px);',
    ];
    for (const file of [
        join(app, '../styles.scss'),
        join(app, '../../projects/fd-tour/src/lib/fd-tour-host.scss'),
        ...controls.map(file => join(kit, file)),
    ]) {
        await checkSpacingCases(file, [...allowed, 'position: fixed;'], [...rejected, 'color: #fff;'], rule);
    }
    for (const name of styles) {
        await checkSpacingCases(join(app, `../styles/${name}.scss`), [...allowed, 'color: #fff;'], [...rejected, 'position: fixed;'], rule);
    }
    await checkSpacingCases(
        join(kit, 'bar-chart/fd-ui-bar-chart.scss'),
        ['--fd-bar-chart-axis-width: calc(3ch + var(--fd-space-md));'],
        rejected,
        rule,
    );
    await checkSpacingCases(
        join(app, '../../projects/fd-tour/src/lib/fd-tour-host.scss'),
        ['transform: translateY(var(--fd-space-xs));'],
        rejected,
        rule,
    );
    await checkSpacingCases(join(kit, 'colors.scss'), ['--fd-button-gap: var(--fd-space-xxs);'], ['transition: all 1s;'], rule);
});

test('shared geometry covers marker dimensions, progress tracks, header shifts and chart label calculations', async () => {
    const rule = 'declaration-property-value-disallowed-list';
    const allowed = [
        'inline-size: var(--fd-size-marker-lg);',
        'height: var(--fd-size-progress-height-sm);',
        'background: var(--fd-bg-calendar-hatch);',
        '--title-shift: calc(-1 * var(--fd-space-card-item-gap) / 2);',
    ];
    const rejected = [
        'width: var(--fd-space-xxs);',
        'min-height: calc(var(--fd-size-control-sm) - 2 * var(--fd-space-micro));',
        '--diary-macro-height: calc(2rem + var(--fd-space-xs));',
        '--title-shift: calc(-1 * var(--fd-space-xxs));',
        'translate: 0 calc(var(--fd-space-sm) / 2);',
        'transform: translateY(calc(-100% - var(--fd-space-micro)));',
        'background: repeating-linear-gradient(-45deg, currentColor 0 var(--fd-space-micro), transparent var(--fd-space-micro) var(--fd-space-xs));',
    ];
    for (const file of [
        '../styles.scss',
        'components/shared/meal-card/meal-card.scss',
        'features/meals/components/detail/meal-detail/meal-detail.scss',
        'features/meals/components/quick-meal-drawer/quick-meal-panel.scss',
        'features/meals/pages/list/diary-summary.scss',
        'features/meals/pages/list/diary-week.scss',
        'features/meals/pages/list/meal-list-sections/meal-day-macros.scss',
        'features/cycle-tracking/pages/cycle-calendar-card/cycle-calendar-card.scss',
        'features/cycle-tracking/pages/cycle-history-card/cycle-history-card.scss',
    ]) {
        await checkSpacingCases(join(app, file), allowed, rejected, rule);
    }
    for (const file of [
        'bar-chart/fd-ui-bar-chart-axis.scss',
        'bar-chart/fd-ui-bar-chart-surface.scss',
        'chart/_reference-label.scss',
        'image-preview-dialog/fd-ui-image-preview-dialog.scss',
        'pie-chart/fd-ui-pie-chart.scss',
        'segmented-toggle/fd-ui-segmented-toggle.scss',
    ]) {
        await checkSpacingCases(join(kit, file), allowed, [...rejected, 'right: var(--fd-space-sm);'], rule);
    }
    await checkSpacingCases(
        join(kit, 'calendar/fd-ui-calendar-week.scss'),
        [...allowed, 'right: var(--fd-space-xxs);', 'bottom: var(--fd-space-xs);'],
        rejected,
        rule,
    );
});

test('shared overlays, progress and chart labels reject primitives without changing nearby local geometry', async () => {
    for (const [codeFilename, allowed, rejected] of [
        [
            join(app, 'features/meals/dialogs/photo-recognition-dialog/meal-photo-recognition-dialog.scss'),
            [
                '.photo-ai-dialog__scan-line { right: var(--fd-space-md); }',
                '@keyframes photo-ai-scan { 0% { top: var(--fd-space-sm); } }',
                '.photo-ai-dialog__status { top: var(--fd-space-card-section-gap); }',
            ],
            ['.photo-ai-dialog__annotation-toggle { right: var(--fd-space-sm); }', '.photo-ai-dialog__status { top: var(--fd-space-sm); }'],
        ],
        [
            join(kit, 'toast/fd-ui-toast-item.scss'),
            [
                '.fd-ui-toast-host__dial { height: calc(var(--fd-size-control-xxs) - var(--fd-space-micro)); }',
                '.fd-ui-toast-host__progress { height: var(--fd-size-progress-height-sm); }',
            ],
            ['.fd-ui-toast-host__progress { height: var(--fd-space-xxs); }'],
        ],
        [
            join(kit, 'line-chart/fd-ui-line-chart.scss'),
            [
                ':host { --fd-line-chart-x-axis-label-offset: var(--fd-space-sm); }',
                '.fd-ui-line-chart__reference-label { &--top { transform: translateY(var(--fd-space-card-tight-gap)); } }',
            ],
            ['.fd-ui-line-chart__reference-label { &--top { transform: translateY(calc(var(--fd-space-xxs) / 2)); } }'],
        ],
        [
            join(kit, 'trend-chart/fd-ui-trend-chart.scss'),
            [
                '.trend__column--missing .trend__value { width: min(65%, var(--fd-space-sm)); }',
                '.trend--dense .trend__column--missing .trend__value { width: var(--fd-size-marker-sm); }',
            ],
            [
                '.trend__reference-label { inset-inline-end: var(--fd-space-xxs); }',
                '.trend--dense .trend__column--missing .trend__value { width: var(--fd-space-xxs); }',
            ],
        ],
    ]) {
        const code = [...allowed, ...rejected].join('\n');
        const result = await stylelint.lint({ code, codeFilename });
        const warnings = result.results[0].warnings.filter(warning => warning.rule === ruleName);
        assert.deepEqual(
            warnings.map(warning => warning.line),
            rejected.map((_, index) => allowed.length + index + 1),
            codeFilename,
        );
    }
});

test('compact nutrition inputs override only shared spacing roles', async () => {
    for (const file of [labelStyles, join(app, 'components/shared/nutrition-editor/nutrition-editor.scss')]) {
        await checkSpacingCases(
            file,
            ['--fd-space-card-section-gap: var(--fd-space-card-inline-gap);'],
            ['--fd-space-sm: var(--fd-space-card-inline-gap);', 'float: left;'],
            'property-disallowed-list',
        );
        await checkTemplateSpacing(file);
    }
});

test('public pages, guest recipes and preview controls keep primitive spacing out of templates and Angular hosts', async () => {
    for (const directory of [
        'features/public',
        'features/recipes/pages/public-catalog',
        'features/recipes/pages/public-detail',
        'components/shared/appearance-dialog',
        'components/shared/meals-preview',
    ]) {
        const root = join(app, directory);
        for (const file of await readdir(root, { recursive: true })) {
            if (file.endsWith('.html') || (file.endsWith('.ts') && !file.endsWith('.spec.ts'))) {
                await checkTemplateSpacing(join(root, file));
            }
        }
    }
});

test('public legal typography uses shared spacing for projected and translated content', async () => {
    const typography = parse(await readFile(join(app, '../styles/typography.scss'), 'utf8'));
    const legal = typography.nodes.find(node => node.type === 'rule' && node.selector === '.fd-legal-content');
    assert.ok(legal);
    assert.doesNotMatch(legal.toString(), primitiveSpacing);
});

test('public spacing rejects primitives inside offsets, custom properties and responsive calculations', async () => {
    const rule = 'declaration-property-value-disallowed-list';
    const allowed = [
        'padding-block: clamp(var(--fd-space-card-wide-gap), 5vw, calc(2 * var(--fd-landing-section-gap)));',
        'gap: var(--fd-landing-group-gap);',
        'inset-inline-start: var(--fd-space-card-item-gap);',
    ];
    const rejected = [
        'padding-block: clamp(var(--fd-space-card-wide-gap), 5vw, calc(2 * var(--fd-space-xxl)));',
        'gap: var(--fd-space-xl);',
        'margin: 0 var(--fd-space-lg);',
        '--preview-offset: calc(var(--fd-space-md) + 1%);',
        'inset-inline-end: var(--fd-space-sm);',
        'right: var(--fd-space-xs);',
        'width: var(--fd-space-xxs);',
        'height: var(--fd-space-2xs);',
        'box-shadow: 0 0 0 var(--fd-space-micro) currentColor;',
        'gap: var(--fd-space-card-item-gap, 4px);',
    ];
    // Only public pages have the full-screen layout exception.
    const fullScreen = ['position: fixed;', 'width: 100vw;', 'height: 100vh;'];
    await checkSpacingCases(
        join(app, 'features/public/pages/seo-landing/examples/day-example.scss'),
        [...allowed, ...fullScreen],
        rejected,
        rule,
    );
    for (const file of [
        '../styles/_public-showcase.scss',
        'features/recipes/pages/public-catalog/_catalog-guest.scss',
        'features/recipes/pages/public-detail/_detail-guest.scss',
        'components/shared/appearance-dialog/appearance-dialog.scss',
        'components/shared/meals-preview/meals-preview.scss',
    ]) {
        await checkSpacingCases(join(app, file), allowed, [...rejected, ...fullScreen], rule);
    }
});

test('shared spacing exceptions stay local to the component that owns them', async () => {
    const exceptions = new Map([
        ['error-state', 'padding: var(--fd-space-empty-state-padding);'],
        ['marketing-consent', 'inset-inline: var(--fd-space-toast-viewport-inset);'],
        ['notifications-dialog', 'padding: var(--fd-space-inline-alert-notice-padding);'],
        ['unsaved-changes-dialog', 'padding-inline: var(--fd-space-dialog-padding);'],
    ]);
    for (const component of sharedSpacingComponents) {
        const own = exceptions.get(component);
        await checkSpacingCases(
            join(app, 'components/shared', component, `${component}.scss`),
            ['inset-inline-end: var(--fd-space-card-item-gap);', ...(own ? [own] : [])],
            ['inset-block-start: 6px;', ...Array.from(exceptions.values()).filter(value => value !== own)],
        );
    }
});

test('shared spacing also covers Angular hosts and skeleton size defaults', async () => {
    for (const component of [...sharedSpacingComponents, ...compositeCards]) {
        const root = join(app, 'components/shared', component);
        for (const file of await readdir(root, { recursive: true })) {
            if (file.endsWith('.ts') && !file.endsWith('.spec.ts')) {
                await checkTemplateSpacing(join(root, file));
            }
        }
    }
});

test('shared spacing covers physical offsets and notification pill geometry', async () => {
    const filename = join(app, 'components/shared/notifications-dialog/notifications-dialog.scss');
    await checkSpacingCases(
        filename,
        ['--fd-pill-padding-inline: calc(var(--fd-space-card-item-gap) + var(--fd-space-card-tight-gap));'],
        ['--fd-pill-padding-inline: 4px;', '--fd-pill-padding-inline: var(--fd-space-xs);'],
    );
    await checkSpacingCases(
        filename,
        ['top: var(--fd-space-card-inline-gap);', '--fd-pill-min-height: var(--fd-size-control-xs);'],
        ['top: var(--fd-space-xs);', '--fd-pill-min-height: calc(var(--fd-size-control-xs) + var(--fd-space-sm));'],
        'declaration-property-value-disallowed-list',
    );
});

test('composite cards keep illustration geometry but only accept card spacing in fallbacks and offsets', async () => {
    for (const component of compositeCards) {
        const root = join(app, 'components/shared', component);
        for (const file of await readdir(root, { recursive: true })) {
            if (!/\.(?:html|scss)$/.test(file)) {
                continue;
            }
            const filename = join(root, file);
            await checkTemplateSpacing(filename);
            if (file.endsWith('.scss')) {
                await checkSpacingCases(
                    filename,
                    ['padding: var(--media-card-padding, var(--fd-space-card-group-gap));', 'padding: 12%;', 'top: 50%;'],
                    [
                        'gap: var(--fd-space-sm);',
                        'padding: var(--media-card-padding, var(--fd-space-xs));',
                        'inset-inline-end: var(--fd-space-2xs);',
                        'top: var(--fd-space-md);',
                        'right: var(--fd-space-dialog-padding);',
                        '--entity-card-action-divider-space: calc(var(--fd-space-card-item-gap) + var(--fd-space-micro));',
                        'gap: var(--fd-space-card-item-gap, 4px);',
                        'position: fixed;',
                    ],
                    'declaration-property-value-disallowed-list',
                );
            }
        }
    }
});

test('navigation and page headers accept their own semantic spacing and reject unrelated gaps', async () => {
    await checkSpacingCases(
        join(app, 'shell/sidebar/sidebar.scss'),
        ['gap: var(--fd-space-sidebar-link-gap);', 'padding: var(--fd-space-sidebar-mobile-sheet-padding);'],
        ['gap: var(--fd-space-page-header-gap);', 'inset-block-start: 4px;'],
    );
    await checkSpacingCases(
        join(app, 'components/shared/page-header/page-header.scss'),
        ['gap: var(--fd-space-page-header-gap);', 'padding-inline: var(--fd-layout-page-horizontal-padding);'],
        ['gap: var(--fd-space-sidebar-nav-gap);', 'margin-inline-start: var(--fd-space-sm);'],
    );
});

test('account entry shares panel insets while only the page and banner reserve their own clearances', async () => {
    const auth = join(app, 'features/auth');
    const dialog = join(auth, 'dialogs/auth-dialog/auth-dialog.scss');
    const panel = 'padding: var(--fd-space-dialog-padding);';
    const gutter = 'padding-inline: var(--fd-layout-page-horizontal-padding);';
    const artwork = 'padding-inline-end: var(--artwork-clearance);';
    const safeArea =
        'padding-block: max(var(--fd-space-card-section-gap), env(safe-area-inset-top)) max(var(--fd-space-card-section-gap), env(safe-area-inset-bottom));';
    await checkSpacingCases(join(auth, '_auth-layout.scss'), [panel], [gutter, artwork]);
    await checkSpacingCases(join(auth, 'components/auth-banner/auth-banner.scss'), [artwork], [panel, gutter]);
    await checkSpacingCases(
        join(auth, 'pages/_auth-page.scss'),
        [gutter, safeArea],
        [
            panel,
            artwork,
            safeArea.replace('var(--fd-space-card-section-gap)', '12px'),
            safeArea.replaceAll('--fd-space-card-section-gap', '--fd-space-sm'),
            safeArea.replace('inset-bottom', 'inset-left'),
            safeArea.replace('padding-block', 'gap'),
        ],
    );
    await checkSpacingCases(
        dialog,
        ['inset-block-start: var(--fd-space-card-section-gap);', 'inset-inline-end: var(--fd-space-card-section-gap);'],
        ['inset-block-start: 12px;', 'inset-inline-end: var(--fd-space-sm);', panel, gutter, artwork],
    );
    assert.doesNotMatch(await readFile(dialog, 'utf8'), /^\s*(?:top|right|bottom|left)\s*:/m);
    await checkSpacingCases(
        join(auth, 'components/auth/auth-method-button/auth-method-button.scss'),
        ['--fd-button-padding-x: var(--fd-space-card-item-gap);'],
        ['--fd-button-padding-x: var(--fd-space-xs);', '--fd-button-padding-x: 8px;'],
    );
});

for (const file of ['ai-input-bar', 'ai-input-action-bar']) {
    const filename = join(inputBar, `${file}.scss`);
    test(`${file} accepts themed spacing, resets and the shared border offset`, async () => {
        const declarations = [
            'gap: var(--fd-space-card-inset-x);',
            'padding: 0 var(--fd-space-card-inset-x);',
            'margin-inline: auto;',
            'margin-block-end: inherit;',
            'margin-top: calc(0px - var(--fd-border-width));',
            '--fd-button-padding-x: 0;',
            '--fd-inline-alert-padding: var(--fd-space-card-inset-y) var(--fd-space-card-inset-x);',
            'width: calc(2 * var(--ai-input-control-size) + var(--fd-space-card-inset-x));',
        ];
        assert.deepEqual(await lintSpacing(filename, declarations.join('\n')), []);
    });

    test(`${file} rejects hardcoded, mixed and generic spacing, including component overrides`, async () => {
        const declarations = [
            'row-gap: var(--fd-space-sm);',
            'column-gap: 6px;',
            'padding: 0 8px;',
            'padding-block-end: calc(var(--fd-space-card-inset-x) + 2px);',
            'margin-inline-start: -0.25rem;',
            'margin: var(--fd-space-card-inset-x) var(--fd-space-xs);',
            '--fd-button-text-padding-x: 5px;',
            '--fd-button-gap: var(--ai-input-action-gap);',
            '--fd-inline-alert-padding: 0 var(--fd-space-xxs);',
            '--fd-space-card-inset-x: 6px;',
        ];
        const warnings = await lintSpacing(filename, declarations.join('\n'));
        assert.deepEqual(
            warnings.map(warning => warning.line),
            declarations.map((_, index) => index + 2),
        );
    });
}

for (const { directory, recursive, checkOffsets } of [
    ...mealResultDirectories.map(directory => ({ directory, recursive: true, checkOffsets: true })),
    ...sharedSpacingComponents.map(name => ({ directory: `components/shared/${name}`, recursive: true, checkOffsets: true })),
    { directory: 'components/shared/client-task-list', recursive: true, checkOffsets: true },
    { directory: 'components/shared/dashboard-widget-frame', recursive: true },
    { directory: 'components/shared/day-nutrition-summary', recursive: true },
    { directory: 'components/shared/food-recognition-history', recursive: true, checkOffsets: true },
    { directory: 'components/shared/header-actions-overflow', recursive: true, checkOffsets: true },
    { directory: 'components/shared/image-gallery-editor', recursive: true, checkOffsets: true },
    { directory: 'components/shared/image-upload-field', recursive: true, checkOffsets: true },
    { directory: 'components/shared/meal-card/meal-thumbnail', recursive: true, checkOffsets: true },
    { directory: 'components/shared/measurement-history', recursive: true },
    { directory: 'components/shared/measurement-history-calendar', recursive: true },
    { directory: 'components/shared/measurement-history-chart', recursive: true },
    { directory: 'components/shared/measurement-history-overview', recursive: true },
    { directory: 'components/shared/nutrition-weekly-trend-card', recursive: true },
    { directory: 'components/shared/page-header', recursive: true, checkOffsets: true },
    { directory: 'components/shared/weekly-analysis-offer', recursive: true, checkOffsets: true },
    { directory: 'features/auth', recursive: true, checkOffsets: true },
    { directory: 'features/cycle-tracking', recursive: true },
    { directory: 'features/dashboard/components/cycle-summary-card', recursive: true },
    { directory: 'features/dashboard/components/daily-advice-card', recursive: true },
    { directory: 'features/dashboard/components/dashboard-fasting-card', recursive: true },
    { directory: 'features/dashboard/components/dashboard-passkey-promotion', recursive: true, checkOffsets: true },
    { directory: 'features/dashboard/components/hydration-card', recursive: true },
    { directory: 'features/dashboard/components/meal-timeline', recursive: true },
    { directory: 'features/dashboard/components/tdee-insight-card', recursive: true },
    { directory: 'features/dashboard/components/weight-trend-card', recursive: true },
    { directory: 'features/dashboard/dialogs/dashboard-setup-dialog', recursive: true, checkOffsets: true },
    { directory: 'features/dashboard/pages', recursive: false, checkOffsets: true },
    { directory: 'features/dietologist', recursive: true, checkOffsets: true },
    { directory: 'features/fasting', recursive: true },
    { directory: 'features/gamification', recursive: true },
    { directory: 'features/goals', recursive: true },
    { directory: 'features/lessons', recursive: true },
    { directory: 'features/meal-plans/dialogs', recursive: true, checkOffsets: true },
    { directory: 'features/meal-plans/pages/builder', recursive: true, checkOffsets: true },
    { directory: 'features/meal-plans/pages/detail', recursive: true, checkOffsets: true },
    { directory: 'features/meal-plans/pages/list', recursive: true, checkOffsets: true },
    { directory: 'features/nutrition-assistant', recursive: true, checkOffsets: true },
    { directory: 'features/premium', recursive: true, checkOffsets: true },
    { directory: 'features/products/components/detail', recursive: true, checkOffsets: true },
    { directory: 'features/products/components/list', recursive: true, checkOffsets: true },
    { directory: 'features/products/components/manage', recursive: true, checkOffsets: true },
    { directory: 'features/products/components/public-product-gallery', recursive: true, checkOffsets: true },
    { directory: 'features/products/dialogs/product-ai-recognition-dialog', recursive: true, checkOffsets: true },
    { directory: 'features/products/pages/list', recursive: true, checkOffsets: true },
    { directory: 'features/products/pages/manage', recursive: true, checkOffsets: true },
    { directory: 'features/profile/components/account-deletion-offer', recursive: true },
    { directory: 'features/profile/components/privacy-consent-row', recursive: true },
    { directory: 'features/profile/components/privacy-cycle-settings', recursive: true },
    { directory: 'features/profile/components/privacy-marketing-settings', recursive: true },
    { directory: 'features/profile/dialogs', recursive: true, checkOffsets: true },
    { directory: 'features/profile/pages/privacy-settings', recursive: true },
    { directory: 'features/profile/pages/user-manage', recursive: false },
    { directory: 'features/profile/pages/user-manage-sections/appearance-samples', recursive: true },
    { directory: 'features/profile/pages/user-manage-sections/connected-devices', recursive: true },
    { directory: 'features/profile/pages/user-manage-sections/dietologist-card', recursive: true },
    { directory: 'features/profile/pages/user-manage-sections/dietologist-permissions', recursive: true },
    { directory: 'features/profile/pages/user-manage-sections/dietologist-summary', recursive: true },
    { directory: 'features/profile/pages/user-manage-sections/locale-choices', recursive: true },
    { directory: 'features/profile/pages/user-manage-sections/notifications-card', recursive: true },
    { directory: 'features/profile/pages/user-manage-sections/profile-cover', recursive: true, checkOffsets: true },
    { directory: 'features/profile/pages/user-manage-sections/security-card', recursive: true },
    { directory: 'features/recipes/components/detail', recursive: true, checkOffsets: true },
    { directory: 'features/recipes/components/list', recursive: true, checkOffsets: true },
    { directory: 'features/recipes/components/manage', recursive: true, checkOffsets: true },
    { directory: 'features/recipes/components/public-card', recursive: true, checkOffsets: true },
    { directory: 'features/recipes/pages/list', recursive: true, checkOffsets: true },
    { directory: 'features/recipes/pages/manage', recursive: true, checkOffsets: true },
    { directory: 'features/recommendations', recursive: true, checkOffsets: true },
    { directory: 'features/shopping-lists', recursive: true },
    { directory: 'features/statistics', recursive: true },
    { directory: 'features/waist-history', recursive: true },
    { directory: 'features/weekly-check-in', recursive: true, checkOffsets: true },
    { directory: 'features/weight-history', recursive: true },
    { directory: 'shared/ui/time-zone-picker', recursive: true },
    { directory: 'shell', recursive: false, checkOffsets: true },
    { directory: 'shell/sidebar', recursive: true, checkOffsets: true },
    { directory: '../../projects/fd-ui-kit/src/lib/sidebar', recursive: true, checkOffsets: true },
    { directory: 'features/dashboard/pages/dashboard-sections/dashboard-advice-block', recursive: false },
    { directory: 'features/dashboard/pages/dashboard-sections/dashboard-block', recursive: false, checkOffsets: true },
    { directory: 'features/dashboard/pages/dashboard-sections/dashboard-cycle-block', recursive: false },
    { directory: 'features/dashboard/pages/dashboard-sections/dashboard-edit-hint', recursive: false, checkOffsets: true },
    { directory: 'features/dashboard/pages/dashboard-sections/dashboard-fasting-block', recursive: false, checkOffsets: true },
    { directory: 'features/dashboard/pages/dashboard-sections/dashboard-hydration-block', recursive: false, checkOffsets: true },
    { directory: 'features/dashboard/pages/dashboard-sections/dashboard-meals-block', recursive: false },
    { directory: 'features/dashboard/pages/dashboard-sections/dashboard-nutrition-block', recursive: false },
    { directory: 'features/dashboard/pages/dashboard-sections/dashboard-summary-block', recursive: false },
    { directory: 'features/dashboard/pages/dashboard-sections/dashboard-tdee-block', recursive: false },
    { directory: 'features/dashboard/pages/dashboard-sections/dashboard-trend-block', recursive: false },
]) {
    const root = join(app, directory);
    for (const file of await readdir(root, { recursive })) {
        const filename = join(root, file);
        if (file.endsWith('.scss')) {
            test(`${file} requires shared card spacing tokens`, async () => {
                const allowed = [
                    'row-gap: var(--fd-space-card-inline-gap);',
                    'gap: calc(var(--fd-space-card-item-gap) + var(--fd-space-card-tight-gap)) var(--fd-space-card-wide-gap);',
                    'padding: 0 var(--fd-space-card-padding-x);',
                    'margin-inline: auto;',
                ];
                const rejected = [
                    'column-gap: 4%;',
                    'margin: calc(var(--fd-space-card-header-gap) - 4px);',
                    'padding: calc(var(--fd-space-card-item-gap) + var(--fd-space-xxs));',
                    'gap: var(--fd-space-2xs);',
                    'gap: var(--fd-space-meal-entry-content-gap);',
                    'gap: var(--fd-space-nutrition-trend-chart-gap);',
                    'gap: var(--fd-space-cycle-summary-week-gap);',
                    'gap: var(--fd-space-measurement-chart-gap);',
                    'gap: var(--fd-space-tdee-tracking-gap);',
                    'gap: var(--fd-space-daily-advice-category-gap);',
                    'gap: var(--fd-space-fasting-section-gap);',
                    'gap: var(--fd-space-day-summary-inline-gap);',
                    'padding-block: var(--fd-space-sm);',
                    'gap: var(--fd-space-day-summary-chart-row-gap) var(--fd-space-card-inset-x);',
                    '--pulse-gap: calc(var(--fd-space-xxs) + var(--fd-space-micro));',
                ];
                await checkSpacingCases(filename, allowed, rejected);
                if (checkOffsets) {
                    // Also cover physical offsets and scroll padding outside the Stylelint spacing properties.
                    await checkTemplateSpacing(filename);
                }
            });
        } else if (file.endsWith('.html')) {
            test(`${file} keeps primitive spacing utilities out of card templates`, () => checkTemplateSpacing(filename));
        }
    }
}

for (const feature of [
    'auth',
    'cycle-tracking',
    'dashboard',
    'dietologist',
    'fasting',
    'meal-plans/dialogs',
    'meal-plans/pages/builder',
    'meal-plans/pages/detail',
    'meal-plans/pages/list',
    'nutrition-assistant',
    'premium',
    'products/components/detail',
    'products/components/list',
    'products/components/manage',
    'products/components/public-product-gallery',
    'products/pages/list',
    'products/pages/manage',
    'profile/dialogs',
    'profile/pages/user-manage-sections/profile-cover',
    'recipes/components/detail',
    'recipes/components/list',
    'recipes/components/manage',
    'recipes/pages/list',
    'recipes/pages/manage',
    'recipes/components/public-card',
    'recipes/pages/public-catalog',
    'recommendations',
    'weekly-check-in',
]) {
    test(`${feature.replaceAll('-', ' ')} uses shared spacing on Angular component hosts as well as in templates`, async () => {
        const root = join(app, 'features', feature);
        for (const file of await readdir(root, { recursive: true })) {
            if (file.endsWith('.ts') && !file.endsWith('.spec.ts')) {
                await checkTemplateSpacing(join(root, file));
            }
        }
    });
}

test('food recognition and meal details use shared card spacing without profile or stat tile spacing', async () => {
    const allowed = [
        'inset-inline-end: var(--fd-space-card-inline-gap);',
        'padding: var(--fd-space-card-inset-y) var(--fd-space-card-inset-x);',
        '--fd-emoji-picker-option-padding: var(--fd-space-card-tight-gap);',
        'min-height: var(--fd-size-control-touch);',
        'top: calc(100% - var(--fd-space-card-item-gap));',
    ];
    const rejected = [
        'inset-block-start: 8px;',
        'padding: var(--fd-space-stat-tile-padding);',
        'gap: var(--fd-space-page-card-gap);',
        'row-gap: var(--meal-details-gap);',
        '--fd-actions-gap: var(--fd-space-sm);',
        '--fd-emoji-picker-option-padding: var(--fd-space-xs);',
    ];
    for (const directory of mealResultDirectories) {
        const root = join(app, directory);
        for (const file of await readdir(root, { recursive: true })) {
            if (!/\.(?:scss|html|ts)$/.test(file) || file.endsWith('.spec.ts')) {
                continue;
            }
            const filename = join(root, file);
            if (file.endsWith('.scss')) {
                await checkSpacingCases(filename, allowed, rejected);
            }
            const source = await readFile(filename, 'utf8');
            assert.doesNotMatch(source, /(?:\bfd-gap-|--fd-space-)(?!card-)/, file);
            // Profile spacing shares the card prefix, but belongs only to profile layouts.
            assert.doesNotMatch(source, /(?:\bfd-gap-|--fd-space-)card-profile\b/, file);
        }
    }
});

for (const directory of [
    'components/shared/active-filters',
    'components/shared/nutrient-badges',
    'features/explore/dialogs/recipe-comments-dialog',
    'features/explore/dialogs/report-dialog',
    'features/products/components/favorite-product-row',
    'features/products/components/list/product-list-filters-dialog',
    'features/products/dialogs/product-favorites-picker',
    'features/products/dialogs/product-list-dialog',
    'features/products/dialogs/product-portion-dialog',
    'features/products/dialogs/public-product-preview',
    'features/recipes/components/favorite-recipe-row',
    'features/recipes/components/list/recipe-list-filters-dialog',
    'features/recipes/dialogs/catalog-portion',
    'features/recipes/dialogs/recipe-favorites-picker',
    'features/recipes/dialogs/recipe-select-dialog',
    'features/recipes/dialogs/recipe-weight',
    'shared/dialogs/item-select-dialog',
    'shared/ui/favorites',
]) {
    test(`${directory} uses card spacing and keeps dialog and nutrient offsets in their owners`, async () => {
        const root = join(app, directory);
        const compact = '--fd-space-dialog-padding: var(--fd-space-dialog-padding-sm);';
        const offsets = ['row-gap: var(--row-spacing);', 'margin-block: var(--help-offset);', 'column-gap: var(--fluid-spacing);'];
        for (const file of await readdir(root, { recursive: true })) {
            if (!/\.(?:scss|html|ts)$/.test(file) || file.endsWith('.spec.ts')) {
                continue;
            }
            const filename = join(root, file);
            const shell = filename === join(app, 'shared/dialogs/item-select-dialog/_picker-dialog.scss');
            const source = await checkTemplateSpacing(filename);
            const content = shell ? source.replace(compact, '') : source;
            assert.doesNotMatch(content, /\bfd-gap-(?!card-)|(?:\bfd-gap-|--fd-space-)card-profile\b/, filename);
            for (const [, name] of content.matchAll(/var\(\s*(--fd-space-[\w-]+)/g)) {
                assert.ok(cardSpacing.has(name), `${filename} uses a spacing token outside the shared card scale: ${name}`);
            }
            if (file.endsWith('.scss')) {
                const allowed = [
                    'gap: var(--fd-space-card-item-gap);',
                    'margin: var(--fd-space-card-item-gap) 0 0;',
                    'padding: var(--fd-space-card-inset-y) var(--fd-space-card-inset-x);',
                    'inset-inline-end: var(--fd-space-card-inline-gap);',
                ];
                const rejected = [
                    'row-gap: var(--fd-space-page-card-gap);',
                    'margin: var(--fd-space-xs) 0 0;',
                    'padding: 0 6px;',
                    'inset-block-start: 4px;',
                    '--fd-actions-gap: var(--fd-space-sm);',
                    '--fd-space-dialog-padding: var(--fd-space-dialog-padding-lg);',
                ];
                (shell ? allowed : rejected).push(compact);
                (filename === join(app, 'components/shared/nutrient-badges/nutrient-badges.scss') ? allowed : rejected).push(...offsets);
                await checkSpacingCases(filename, allowed, rejected);
            }
        }
    });
}

test('recommendation grid, artwork and reply offsets stay with their owners', async () => {
    const root = join(app, 'features/recommendations');
    const page = join(root, 'pages/recommendations-page/recommendations-page');
    const thread = join(root, 'components/recommendation-thread/recommendation-thread.scss');
    const outer = 'gap: var(--fd-space-page-card-gap);';
    const artwork = 'padding-inline-end: var(--artwork-clearance);';
    const reply = 'margin: var(--composer-offset);';
    const card = [
        'padding: var(--fd-space-card-padding-y) var(--fd-space-card-padding-x);',
        'inset: 0 var(--fd-space-card-inline-gap) auto;',
    ];
    const rejected = ['inset: 0 var(--fd-space-xs) auto;', 'padding-inline-end: 31%;', '--fd-space-card-profile-padding: 12px;'];
    await checkSpacingCases(`${page}.scss`, [...card, outer], [...rejected, artwork, reply]);
    await checkSpacingCases(join(root, 'components/plan-hero/plan-hero.scss'), [...card, artwork], [...rejected, outer, reply]);
    await checkSpacingCases(thread, [...card, reply], [...rejected, outer, artwork]);
    await checkSpacingCases(join(root, 'components/advice-list/advice-list.scss'), card, [...rejected, outer, artwork, reply]);

    await checkPageContainer(`${page}.html`);
    const offsets = [...(await readFile(thread, 'utf8')).matchAll(/--composer-offset:\s*([^;]+)/g)];
    assert.ok(offsets.length > 0);
    for (const [, value] of offsets) {
        assert.match(value, /^calc\(-1 \* var\(--fd-space-card-(?:inline|item)-gap\)\)$/);
    }
});

test('dietologist page gutters stay outside nested cards, the bulk review and shared client tasks', async () => {
    const root = join(app, 'features/dietologist');
    const tasks = join(app, 'components/shared/client-task-list');
    const outer = ['gap: var(--fd-space-page-card-gap);', 'padding-inline: var(--fd-layout-page-horizontal-padding);'];
    const card = ['inset-inline-end: var(--fd-space-card-inline-gap);', '--fd-button-padding-x: var(--fd-space-card-item-gap);'];
    const rejected = [
        'inset-block-start: 8px;',
        'padding: var(--fd-space-dietologist-padding);',
        '--fd-button-padding-x: var(--fd-space-md);',
    ];
    for (const page of [
        'clients/dietologist-clients-page',
        'client-dashboard/client-dashboard',
        'invitation/dietologist-invitation-page',
    ]) {
        const layout = join(root, 'pages', page);
        await checkSpacingCases(`${layout}.scss`, [...outer, ...card], rejected);
        if (page.startsWith('invitation/')) {
            // The invitation centers a single card outside the standard page header and body.
            assert.match(await readFile(`${layout}.html`, 'utf8'), /\bfd-compact-cards\b/, layout);
        } else {
            await checkPageContainer(`${layout}.html`);
        }
    }
    for (const file of [
        join(root, 'pages/client-dashboard/components/client-dashboard-metric-list.scss'),
        join(root, 'pages/clients/dietologist-client-card/dietologist-client-card.scss'),
        join(root, 'dialogs/bulk-recommendation-review/bulk-recommendation-review.scss'),
        join(tasks, 'client-task-item.scss'),
    ]) {
        await checkSpacingCases(file, card, [...outer, ...rejected]);
    }
    await checkTemplateSpacing(join(tasks, 'client-task-list.ts'));
    await checkTemplateSpacing(join(tasks, 'client-task-item.ts'));
});

test('the nutrition assistant uses compact cards and positions the reply hint with card spacing', async () => {
    const root = join(app, 'features/nutrition-assistant');
    const composer = join(root, 'components/assistant-composer.scss');
    const page = join(root, 'pages/nutrition-assistant-page');
    const allowed = ['inset-inline-end: var(--fd-space-card-item-gap);', 'inset-block-start: var(--fd-space-card-item-gap);'];
    const rejected = [
        'inset-inline-end: var(--fd-space-sm);',
        'inset-block-start: 8px;',
        'gap: var(--fd-space-page-card-gap);',
        'padding: var(--fd-space-assistant-padding);',
        '--fd-button-padding-x: var(--fd-space-md);',
    ];
    await checkSpacingCases(composer, allowed, rejected);
    await checkSpacingCases(`${page}.scss`, allowed, rejected);
    await checkPageContainer(`${page}.html`);
    // The UI kit's custom text clearance isn't a CSS inset property.
    const clearance = /--fd-textarea-end-inset:\s*([^;]+)/.exec(await readFile(composer, 'utf8'))?.[1];
    assert.ok(clearance?.includes('var(--fd-size-control-touch)'));
    assert.match(clearance, /var\(--fd-space-card-item-gap\)/);
});

test('Premium reserves the outer gap for the page and uses compact card spacing in sections and dialogs', async () => {
    const root = join(app, 'features/premium');
    const page = join(root, 'pages/premium-access/premium-access-page');
    const overview = join(root, 'pages/premium-access-sections/overview-card/premium-overview-card.scss');
    const outer = 'gap: var(--fd-space-page-card-gap);';
    const card = [
        'padding: var(--fd-space-card-padding-y) var(--fd-space-card-padding-x);',
        'inset: auto 0 0 auto;',
        '--fd-button-padding-x: var(--fd-space-card-item-gap);',
    ];
    const rejected = [
        'gap: var(--fd-layout-page-section-spacing);',
        'padding: var(--fd-space-premium-padding);',
        'margin-block-start: var(--fd-space-xs);',
        'inset-inline-end: 8px;',
        '--fd-button-padding-x: var(--fd-space-sm);',
    ];
    await checkSpacingCases(`${page}.scss`, [...card, outer], rejected);
    await checkPageContainer(`${page}.html`);
    for (const file of await readdir(root, { recursive: true })) {
        if (!/\.(?:scss|html|ts)$/.test(file) || file.endsWith('.spec.ts')) {
            continue;
        }
        const filename = join(root, file);
        const source = await readFile(filename, 'utf8');
        // Only the illustrated cover resets the outer profile padding and applies its own shared inset.
        const spacing = filename === overview ? source.replaceAll(/--fd-space-card-profile-padding(?:-mobile)?:\s*0;/g, '') : source;
        assert.doesNotMatch(spacing, /--fd-layout-page-section-spacing|(?:\bfd-gap-|--fd-space-)card-profile\b/, file);
        if (filename === `${page}.scss` || filename === `${page}.html`) {
            assert.doesNotMatch(spacing, /(?:\bfd-gap-|--fd-space-)(?!card-|page-card(?:-gap)?\b)/, file);
            continue;
        }
        assert.doesNotMatch(spacing, /(?:\bfd-gap-|--fd-space-)(?!card-)/, file);
        if (file.endsWith('.scss')) {
            await checkSpacingCases(filename, card, [outer, ...rejected]);
        }
    }
});

test('weekly check-in reserves the page gap for the layout and keeps cards, reports and dialogs on card spacing', async () => {
    const weekly = join(app, 'features/weekly-check-in');
    const layout = join(weekly, 'pages/weekly-check-in-page/weekly-check-in-page');
    const outer = 'gap: var(--fd-space-page-card-gap);';
    const card = [
        'padding: var(--fd-space-card-padding-y) var(--fd-space-card-padding-x);',
        'gap: var(--fd-space-card-item-gap);',
        'inset-inline-end: var(--fd-space-card-inline-gap);',
    ];
    const rejected = [
        'padding: 0 12px;',
        'padding-inline-start: clamp(var(--fd-space-card-item-gap), 2cqi, var(--fd-space-card-wide-gap));',
        'margin-block-end: calc(-1 * var(--fd-space-xs));',
        'row-gap: var(--fd-space-sm);',
        'gap: var(--fd-space-weekly-analysis-gap);',
        'inset-block-start: var(--fd-space-xxs);',
        '--fd-button-padding-x: var(--fd-space-md);',
    ];
    await checkSpacingCases(`${layout}.scss`, [...card, outer], rejected);
    for (const file of await readdir(weekly, { recursive: true })) {
        const filename = join(weekly, file);
        if (file.endsWith('.scss') && filename !== `${layout}.scss`) {
            await checkSpacingCases(filename, card, [outer, ...rejected]);
        }
    }
    await checkPageContainer(`${layout}.html`);
});

test('meal plan builder and dialogs reserve select clearance for the recipe picker and page gaps for peer cards', async () => {
    const plans = join(app, 'features/meal-plans');
    const builder = join(plans, 'pages/builder');
    const picker = join(plans, 'dialogs/recipe-plan/recipe-plan-picker.scss');
    const clearance = '--fd-space-control-affix-padding-x: var(--fd-size-control-sm);';
    const card = ['inset-inline-end: var(--fd-space-card-tight-gap);', '--fd-actions-gap: var(--fd-space-card-item-gap);'];
    const rejected = [
        'gap: var(--fd-space-page-card-gap);',
        'margin-block-start: var(--fd-space-xxs);',
        'inset-block-end: 2px;',
        'inset-inline-end: var(--fd-space-micro);',
        '--fd-actions-gap: var(--fd-space-xs);',
        '--fd-space-control-affix-padding-x: var(--fd-size-control-lg);',
    ];
    for (const root of [builder, join(plans, 'dialogs')]) {
        for (const file of await readdir(root, { recursive: true })) {
            const filename = join(root, file);
            if (file.endsWith('.scss')) {
                if (filename === picker) {
                    await checkSpacingCases(filename, [...card, clearance], rejected);
                } else {
                    await checkSpacingCases(filename, card, [clearance, ...rejected]);
                }
            } else if (file.endsWith('.html')) {
                const template = await readFile(filename, 'utf8');
                if (root === builder && ['meal-plan-builder-page.html', 'builder-preview.html'].includes(file)) {
                    assert.match(template, /\bfd-gap-page-card\b/, file);
                } else {
                    assert.doesNotMatch(template, /\bfd-gap-page-card\b/, file);
                }
            }
        }
    }
    await checkPageContainer(join(builder, 'meal-plan-builder-page.html'));
});

test('meal plan details keep page gaps on peer cards and reserve the menu button width only in the header', async () => {
    const detail = join(app, 'features/meal-plans/pages/detail');
    const sections = join(detail, 'meal-plan-detail-sections');
    const outer = 'gap: var(--fd-space-page-card-gap);';
    const menu = 'padding-inline-end: calc(var(--fd-size-control-touch) + var(--fd-space-card-inline-gap));';
    const rejected = [
        'inset-block-start: 0.15rem;',
        'inset-inline-end: var(--fd-space-xs);',
        'padding-inline-end: var(--fd-size-control-compact);',
        '--fd-segmented-toggle-padding-inline: var(--fd-space-sm);',
    ];
    for (const file of ['meal-plan-detail-page.scss', 'plan-totals.scss']) {
        await checkSpacingCases(join(detail, file), [outer], [menu, ...rejected]);
    }
    await checkSpacingCases(join(sections, 'meal-plan-detail-header/meal-plan-detail-header.scss'), [menu], [outer, ...rejected]);
    for (const file of [
        join(detail, 'plan-navigation.scss'),
        join(detail, 'plan-week.scss'),
        join(sections, 'meal-plan-detail-days/meal-plan-detail-days.scss'),
    ]) {
        await checkSpacingCases(file, ['inset-inline-end: var(--fd-space-card-tight-gap);'], [outer, menu, ...rejected]);
    }
    // The current-day marker must use the logical insets checked by Stylelint.
    assert.doesNotMatch(await readFile(join(detail, 'plan-navigation.scss'), 'utf8'), /^\s*(?:top|right|bottom|left)\s*:/m);
    await checkPageContainer(join(detail, 'meal-plan-detail-page.html'));
});

test('the meal plan catalog reserves artwork and bookmark spacing only in their own components', async () => {
    const catalog = join(app, 'features/meal-plans/pages/list');
    const sections = join(catalog, 'meal-plan-list-sections');
    const illustration = 'padding-inline-end: var(--illustration-width);';
    const content = [
        'padding-inline-end: var(--fd-size-control-compact);',
        'inset: var(--cover-thread-inset);',
        'padding: var(--fd-space-empty-state-padding);',
    ];
    const rejected = [
        'inset-block-start: var(--fd-space-md);',
        'inset-inline-end: var(--fd-space-xs);',
        'padding-inline-end: var(--fd-size-control-lg);',
        '--fd-segmented-toggle-padding-inline: var(--fd-space-xxs);',
    ];
    await checkSpacingCases(join(catalog, 'meal-plans-list-page.scss'), [illustration], [...content, ...rejected]);
    await checkSpacingCases(join(sections, 'meal-plan-list-content/meal-plan-list-content.scss'), content, [illustration, ...rejected]);
    await checkSpacingCases(
        join(sections, 'meal-plan-list-filters/meal-plan-list-filters.scss'),
        [],
        [illustration, ...content, ...rejected],
    );
    await checkPageContainer(join(catalog, 'meal-plans-list-page.html'));
});

test('the product dialog can use compact panel padding without leaking it into the shared gallery', async () => {
    const components = join(app, 'features/products/components');
    const compact = '--fd-space-dialog-padding-lg: var(--fd-space-dialog-padding-sm);';
    const rejected = [
        '--fd-space-dialog-header-margin-bottom: var(--fd-space-md);',
        'margin-top: var(--fd-space-dialog-footer-margin-top);',
        'gap: var(--fd-space-page-card-gap);',
        'padding-inline-end: var(--fd-size-control-touch);',
        'inset-inline-end: 4px;',
    ];
    await checkSpacingCases(join(components, 'detail/product-detail/product-detail.scss'), [compact], rejected);
    await checkSpacingCases(join(components, 'public-product-gallery/public-product-gallery.scss'), [], [compact, ...rejected]);
});

test('the upload field supports crop dialog spacing while gallery tiles keep card spacing', async () => {
    const shared = join(app, 'components/shared');
    const upload = join(shared, 'image-upload-field/image-upload-field');
    const card = ['inset: 0;', 'inset-inline-end: var(--fd-space-card-action-gap);'];
    const dialog = [
        'padding: var(--fd-space-dialog-padding) var(--fd-space-dialog-padding-lg);',
        'gap: var(--fd-space-dialog-heading-gap);',
    ];
    const rejected = [
        'padding: var(--fd-space-card-item-gap) var(--fd-space-lg);',
        'gap: var(--fd-space-page-card-gap);',
        'inset: 0 12px auto;',
        'inset-inline-end: var(--fd-space-xs);',
        '--fd-button-padding-x: var(--fd-space-sm);',
    ];
    await checkSpacingCases(`${upload}.scss`, [...card, ...dialog], rejected);
    await checkSpacingCases(join(shared, 'image-gallery-editor/image-gallery-editor.scss'), card, [...dialog, ...rejected]);

    const dialogSpacing = new Set(Array.from(tokens.matchAll(/(--fd-space-dialog-[\w-]+):/g), ([, name]) => name));
    for (const extension of ['scss', 'html', 'ts']) {
        const filename = `${upload}.${extension}`;
        const source = await checkTemplateSpacing(filename);
        assert.doesNotMatch(source, /\bfd-gap-(?!card-|dialog-)|(?:\bfd-gap-|--fd-space-)card-profile\b/, filename);
        for (const [name] of source.matchAll(/--fd-space-[\w-]+/g)) {
            assert.ok(cardSpacing.has(name) || dialogSpacing.has(name), `${filename} requires shared card or dialog spacing: ${name}`);
        }
    }
});

test('label recognition reserves unit clearance only in the form and keeps page gaps out of photos and history', async () => {
    const clearance = '--fd-space-control-affix-padding-x: var(--fd-size-control-xs);';
    const card = ['inset-inline-end: var(--fd-space-card-tight-gap);', '--fd-actions-gap: var(--fd-space-card-item-gap);'];
    const rejected = [
        'inset-block-end: 4px;',
        'inset-inline-end: var(--fd-space-xxs);',
        'gap: var(--fd-space-page-card-gap);',
        '--fd-button-text-padding-x: var(--fd-space-sm);',
        '--fd-space-control-affix-padding-x: var(--fd-size-control-md);',
    ];
    for (const root of [
        labelDialog,
        join(app, 'components/shared/image-gallery-editor'),
        join(app, 'components/shared/food-recognition-history'),
    ]) {
        for (const file of await readdir(root, { recursive: true })) {
            const filename = join(root, file);
            if (file.endsWith('.scss')) {
                if (filename === labelStyles) {
                    await checkSpacingCases(filename, [...card, clearance], rejected);
                } else {
                    await checkSpacingCases(filename, card, [clearance, ...rejected]);
                }
            } else if (file.endsWith('.html') || (file.endsWith('.ts') && !file.endsWith('.spec.ts'))) {
                if (file.endsWith('.ts')) {
                    await checkTemplateSpacing(filename);
                }
                assert.doesNotMatch(await readFile(filename, 'utf8'), /\bfd-gap-page-card\b|--fd-space-page-card-gap\b/, file);
            }
        }
    }
});

test('the product list limits page gaps to peer groups and reserves two touch targets in the catalog header', async () => {
    const products = join(app, 'features/products');
    const list = join(products, 'components/list');
    const outer = 'gap: var(--fd-space-page-card-gap);';
    const actions = 'padding-inline-end: calc(var(--fd-size-control-touch) + var(--fd-size-control-touch));';
    const rejected = [
        'padding-inline-end: calc(2 * var(--action));',
        'padding-inline-end: var(--fd-size-control-md);',
        'inset-block-start: var(--fd-space-sm);',
        '--fd-card-padding-top: 12px;',
    ];
    for (const file of [
        join(products, 'pages/list/product-list-page.scss'),
        join(list, 'product-list-sections/product-list-groups/product-list-groups.scss'),
    ]) {
        await checkSpacingCases(file, [outer], [actions, ...rejected]);
    }
    await checkSpacingCases(join(list, 'product-catalog/product-catalog.scss'), [actions], [outer, ...rejected]);
    for (const file of [
        'product-list-base/product-list-base.scss',
        'product-catalog/product-thumbnail.scss',
        'product-list-filters-dialog/product-list-filters-dialog.scss',
    ]) {
        await checkSpacingCases(join(list, file), [], [outer, actions, ...rejected]);
    }
});

test('the compact product list uses the same catalog for loading and loaded rows', async () => {
    const template = await checkPageContainer(join(app, 'features/products/components/list/product-list-base/product-list-base.html'));
    const classes = [...template.matchAll(/\bclass="([^"]+)"/g)].map(match => match[1].split(/\s+/));
    assert.ok(classes.some(names => names.includes('product-list')));
    assert.match(template, /<fd-page-skeleton>\s*<fd-product-catalog\b[^>]*\[loading\]="true"/);
    assert.match(template, /<fd-product-catalog\b[^>]*\[items\]="allProductItems\(\)"/);
});

test('the recipe library keeps the page gap on grids and reserves the favorite button width only on recipe cards', async () => {
    const recipes = join(app, 'features/recipes');
    const results = join(recipes, 'components/list/recipe-list-sections/recipe-list-results');
    const outer = 'gap: var(--fd-space-page-card-gap);';
    const favorite = 'padding-inline-end: var(--fd-size-control-md);';
    const rejected = [
        'padding: var(--inset);',
        'padding-inline-end: var(--fd-size-control-lg);',
        'inset-inline-end: var(--fd-space-xs);',
        '--fd-segmented-toggle-padding-inline: 4px;',
    ];
    for (const file of [
        join(recipes, 'pages/list/recipe-list.scss'),
        join(results, 'recipe-list-results.scss'),
        join(results, '_recipe-results.scss'),
    ]) {
        await checkSpacingCases(file, [outer], [favorite, ...rejected]);
    }
    await checkSpacingCases(join(results, 'recipe-library-card.scss'), [favorite], [outer, ...rejected]);
    for (const file of [
        join(recipes, 'pages/list/_recipe-toolbar.scss'),
        join(results, 'recipe-library-card-skeleton.scss'),
        join(results, 'recipe-results-view.scss'),
        join(recipes, 'components/list/recipe-list-filters-dialog/recipe-list-filters-dialog.scss'),
    ]) {
        await checkSpacingCases(file, [], [outer, favorite, ...rejected]);
    }
    await checkPageContainer(join(recipes, 'pages/list/recipe-list.html'));
});

async function checkEditorSpacing(feature, form, extraStacks = []) {
    const editor = join(app, 'features', `${feature}s`, 'components/manage');
    const outer = 'gap: var(--fd-space-page-card-gap);';
    const allowed = [
        'padding: var(--fd-space-card-padding-y) var(--fd-space-card-padding-x);',
        '--fd-segmented-toggle-padding-inline: var(--fd-space-card-item-gap);',
    ];
    const rejected = [
        'padding: var(--fd-space-md);',
        'padding: 0 12px;',
        'gap: var(--editor-gap);',
        'inset-block-start: var(--fd-space-md);',
        '--fd-segmented-toggle-padding-inline: var(--fd-space-xxs);',
    ];
    const stacks = [form, ...extraStacks].map(name => join(name, name));
    for (const file of await readdir(editor, { recursive: true })) {
        const isStack = stacks.includes(file.replace(/\.(?:html|scss)$/, ''));
        if (file.endsWith('.html') && !isStack) {
            assert.doesNotMatch(await readFile(join(editor, file), 'utf8'), /\bfd-gap-page-card\b|--fd-space-page-card-gap\b/, file);
        }
        if (!file.endsWith('.scss')) {
            continue;
        }
        if (isStack) {
            await checkSpacingCases(join(editor, file), [outer, ...allowed], rejected);
        } else {
            await checkSpacingCases(join(editor, file), allowed, [outer, ...rejected]);
        }
    }
    const template = await checkPageContainer(join(editor, form, form + '.html'));
    const classes = [...template.matchAll(/\bclass="([^"]+)"/g)].map(match => match[1].split(/\s+/));
    assert.ok(classes.some(names => names.includes(`${feature}-manage`)));
    assert.ok(classes.some(names => names.includes(`${feature}-manage__form`) && names.includes('fd-gap-page-card')));
}

test('product creation and editing share compact cards and reserve the page gap for the form grid', async () => {
    await checkEditorSpacing('product', 'product-manage-form');
});

test('recipe creation and editing share compact cards and reserve the page gap for stacks of peer cards', async () => {
    await checkEditorSpacing('recipe', 'recipe-manage', ['recipe-review', 'recipe-steps-list']);
});

test('the recipe catalog separates page, card, action and guest spacing', async () => {
    const recipes = join(app, 'features/recipes');
    const catalog = join(recipes, 'pages/public-catalog');
    const card = 'padding: var(--fd-space-card-padding-y) var(--fd-space-card-padding-x);';
    const outer = 'gap: var(--fd-space-page-card-gap);';
    const action = 'padding-inline-end: var(--fd-size-control-md);';
    const landing = 'padding-block: var(--fd-landing-section-space-compact);';
    const rejected = [
        'gap: var(--fd-space-md);',
        'margin-top: var(--fd-space-xs);',
        'padding: 12px;',
        'inset-inline-end: var(--fd-space-sm);',
        'padding: var(--catalog-inset);',
    ];
    for (const name of ['public-catalog', 'catalog-balance', 'catalog-results']) {
        const file = join(catalog, name + '.scss');
        if (name === 'catalog-results') {
            await checkSpacingCases(file, [card, outer, landing], [action, ...rejected]);
        } else {
            await checkSpacingCases(file, [card], [outer, action, landing, ...rejected]);
        }
        await checkTemplateSpacing(file);
        await checkTemplateSpacing(join(catalog, name + '.html'));
    }
    await checkSpacingCases(join(recipes, 'components/public-card/public-card.scss'), [card, action], [outer, landing, ...rejected]);
    await checkPageContainer(join(catalog, 'public-catalog.html'));
});

test('personal recipe details and cooking steps use only shared card spacing inside the dialog', async () => {
    const detail = join(app, 'features/recipes/components/detail');
    const allowed = ['inset-inline-end: var(--fd-space-card-inline-gap);', 'padding-block: var(--fd-space-card-item-gap);'];
    const rejected = [
        'gap: var(--fd-space-page-card-gap);',
        'padding: var(--fd-page-container-padding);',
        'inset-block-end: 4px;',
        'row-gap: var(--recipe-step-gap);',
        '--fd-button-padding-x: var(--fd-space-sm);',
    ];
    for (const file of await readdir(detail, { recursive: true })) {
        const filename = join(detail, file);
        if (file.endsWith('.scss')) {
            await checkSpacingCases(filename, allowed, rejected);
        } else if (file.endsWith('.html') || (file.endsWith('.ts') && !file.endsWith('.spec.ts'))) {
            assert.doesNotMatch(await readFile(filename, 'utf8'), /(?:\bfd-gap-|--fd-space-)(?!card-)/, file);
        }
    }
});

test('only the recipe detail page owns the page gap and container padding', async () => {
    const recipes = join(app, 'features/recipes');
    const detail = join(recipes, 'pages/public-detail');
    const page = ['gap: var(--fd-space-page-card-gap);', 'padding: var(--fd-page-container-padding);'];
    const card = ['padding: var(--fd-space-card-padding-y) var(--fd-space-card-padding-x);', 'gap: var(--fd-space-card-item-gap);'];
    const landing = 'padding-block: var(--fd-landing-section-space-compact);';
    const rejected = [
        'gap: var(--fd-space-lg);',
        'margin-bottom: var(--fd-space-xs);',
        'padding: 12px;',
        'column-gap: clamp(var(--fd-space-xl), 5vw, var(--fd-space-xxl));',
        'inset-inline-start: var(--fd-space-md);',
        'padding: var(--recipe-inset);',
        landing,
    ];
    await checkSpacingCases(join(detail, '_detail-guest.scss'), [landing], ['padding: 12px;']);
    for (const name of ['public-detail', 'public-gallery', 'public-ingredients', 'public-nutrition', 'public-steps']) {
        const isPage = name === 'public-detail';
        const folder = isPage ? detail : join(recipes, 'components', name);
        const file = join(folder, name + '.scss');
        if (isPage) {
            await checkSpacingCases(file, [...card, ...page], rejected);
        } else {
            await checkSpacingCases(file, card, [...page, ...rejected]);
        }
        await checkTemplateSpacing(file);
        await checkTemplateSpacing(join(folder, name + '.html'));
        await checkTemplateSpacing(join(folder, name + '.ts'));
    }
});

test('cycle tracking keeps page gaps, calendar spacing, cover offsets and dialog padding with their owners', async () => {
    const cycle = join(app, 'features/cycle-tracking');
    const outer = 'gap: var(--fd-space-page-card-gap);';
    const calendar = 'gap: var(--fd-space-calendar-grid-gap);';
    const footer = 'padding-top: var(--fd-space-dialog-footer-padding-top);';
    const cover = [
        'margin-block: var(--details-offset);',
        'margin-inline-start: var(--details-start);',
        'margin-block-start: var(--settings-offset);',
        'inset-inline-end: var(--illustration-offset);',
        'inset-block: var(--fd-size-control-sm) auto;',
    ];
    const cases = [
        ['pages/cycle-tracking-page.scss', [outer, calendar]],
        ['components/cycle-setup/cycle-setup.scss', [outer]],
        ['pages/cycle-journal-hero/cycle-journal-hero.scss', cover],
        ['pages/cycle-episode-history/cycle-episode-history.scss', [footer]],
        ['pages/cycle-calendar-card/cycle-calendar-card.scss', []],
        ['dialogs/cycle-day-editor-dialog/cycle-day-editor-dialog.scss', []],
    ];
    const rejected = ['inset-inline-end: 3%;', '--fd-button-gap: var(--fd-space-2xs);'];
    for (const [file, allowed] of cases) {
        const foreign = [outer, calendar, footer, ...cover].filter(value => !allowed.includes(value));
        await checkSpacingCases(join(cycle, file), allowed, [...foreign, ...rejected]);
    }
    await checkPageContainer(join(cycle, 'pages/cycle-tracking-page.html'));
});

test('fasting scopes the panorama, progress segments, history and control offsets to their owners', async () => {
    const fasting = join(app, 'features/fasting');
    const outer = 'gap: var(--fd-space-page-card-gap);';
    const cases = [
        ['pages/fasting-page/fasting-page.scss', ['padding-block-end: var(--welcome-scenery);']],
        [
            'components/fasting-redesign-preview/_fasting-layout.scss',
            [outer, 'gap: var(--scenery-height);', 'margin-inline: var(--marker-clearance);'],
        ],
        [
            'components/fasting-redesign-preview/fasting-redesign-preview.scss',
            [outer, 'inset-block: var(--scenery-top) var(--scenery-bottom);'],
        ],
        [
            'components/fasting-redesign-preview/fasting-redesign-history.scss',
            ['margin-inline: var(--row-extension);', 'inset-inline: var(--row-offset);'],
        ],
        ['components/fasting-redesign-preview/fasting-redesign-cycle.scss', ['gap: var(--fd-border-width-default);']],
        ['components/fasting-redesign-preview/fasting-redesign-strip.scss', []],
        ['components/fasting-protocol-dialog/fasting-mode-cards.scss', [outer]],
        [
            'components/fasting-history-item/fasting-history-item.scss',
            ['padding-left: calc(var(--fd-space-card-section-gap) + var(--accent-clearance));'],
        ],
        ['components/fasting-history-dialog/fasting-history-dialog.scss', ['inset-inline-end: var(--separator-offset);']],
        [
            'components/fasting-controls/fasting-controls.scss',
            ['margin: var(--notice-offset) 0 0;', 'margin-inline-start: calc(var(--fd-size-icon-md) + var(--fd-space-card-section-gap));'],
        ],
        ['components/fasting-check-in-dialog/fasting-check-in-dialog.scss', []],
    ];
    const geometry = new Set(cases.flatMap(([, allowed]) => allowed));
    const rejected = ['padding: var(--inset);', 'inset-block: -2rem auto;', '--fd-button-padding-x: var(--fd-space-xs);'];
    for (const [file, allowed] of cases) {
        const foreign = [...geometry].filter(value => !allowed.includes(value));
        const filename = join(fasting, file);
        await checkSpacingCases(filename, allowed, [...foreign, ...rejected]);
        await checkTemplateSpacing(filename);
    }
    await checkPageContainer(join(fasting, 'pages/fasting-page/fasting-page.html'));
});

test('measurement history scopes page, illustration, chart and calendar geometry to their owners', async () => {
    const shared = join(app, 'components/shared');
    const cases = [
        ['measurement-history/_layout.scss', ['gap: var(--fd-space-page-card-gap);']],
        [
            'measurement-history-overview/measurement-history-overview.scss',
            [
                'padding-inline-end: var(--illustration-clearance);',
                'inset: var(--illustration-position);',
                'padding-inline-start: var(--metric-separation);',
                'margin-inline-start: var(--value-offset);',
                'margin-inline-start: var(--goal-offset);',
            ],
        ],
        ['measurement-history-calendar/measurement-history-calendar.scss', ['gap: var(--calendar-gutter);']],
        ['measurement-history-chart/measurement-history-chart.scss', ['inset: var(--refresh-center);']],
        ['measurement-history-chart/measurement-history-plot.scss', ['margin-inline: var(--axis-start) var(--axis-end);']],
        ['measurement-history-chart/measurement-history-period.scss', []],
    ];
    const forbidden = ['inset-inline-start: 3%;', '--fd-button-padding-x: var(--fd-space-sm);'];
    const geometry = cases.flatMap(([, allowed]) => allowed);
    for (const [file, allowed] of cases) {
        const foreign = geometry.filter(value => !allowed.includes(value));
        const filename = join(shared, file);
        await checkSpacingCases(filename, allowed, [...foreign, ...forbidden]);
        await checkTemplateSpacing(filename);
    }
    for (const metric of ['weight', 'waist']) {
        const feature = join(app, `features/${metric}-history`);
        const dialog = join(feature, `dialogs/${metric}-goal-history-dialog/${metric}-goal-history-dialog.scss`);
        const page = join(feature, `pages/${metric}-history-page/${metric}-history-page.html`);
        await checkSpacingCases(dialog, [], [...geometry, ...forbidden]);
        await checkPageContainer(page);
    }
});

test('shopping list spacing keeps the outer gap and checkbox offsets local to their layouts', async () => {
    const pages = join(app, 'features/shopping-lists/pages');
    const outer = 'gap: var(--fd-space-page-card-gap);';
    const row = [
        'padding-inline: var(--label-indent) calc(var(--fd-size-control-touch) + var(--fd-space-card-inline-gap));',
        'margin-inline-start: var(--label-offset);',
    ];
    const primitive = ['--fd-space-checkbox-label-gap: var(--fd-space-xs);', 'inset-inline-end: var(--fd-space-xs);'];
    await checkSpacingCases(join(pages, 'shopping-list-page/_shopping-list-layout.scss'), [outer], [...row, ...primitive]);
    await checkSpacingCases(join(pages, 'shopping-list-items-panel/shopping-list-items-panel.scss'), row, [outer, ...primitive]);
    await checkSpacingCases(join(pages, 'shopping-list-page/shopping-list-skeleton.scss'), [], [outer, ...row, ...primitive]);
});

test('gamification scopes the page gap to the habit path and the trophy offset to its skeleton', async () => {
    const pages = join(app, 'features/gamification/pages');
    const path = join(pages, 'gamification-page-sections/habit-path');
    const page = join(pages, 'gamification-page/gamification-page');
    const outer = 'gap: var(--fd-space-page-card-gap);';
    const trophy = 'inset-inline-end: var(--trophy-inline-end);';
    const rejected = ['inset-inline-end: 8%;', 'gap: var(--fd-space-gamification-shelf-gap);'];
    await checkSpacingCases(join(path, 'gamification-habit-path.scss'), [outer], [trophy, ...rejected]);
    await checkSpacingCases(join(path, 'gamification-skeleton.scss'), [trophy], [outer, ...rejected]);
    await checkSpacingCases(join(path, 'gamification-badge-collection.scss'), [], [outer, trophy, ...rejected]);
    await checkSpacingCases(`${page}.scss`, [], [outer, trophy, ...rejected]);
    await checkPageContainer(`${page}.html`);
});

test('gamification avoids primitive spacing in progress heights and medal scroll offsets', async () => {
    const path = join(app, 'features/gamification/pages/gamification-page-sections/habit-path');
    await checkTemplateSpacing(join(path, 'gamification-habit-path.scss'));
    await checkTemplateSpacing(join(path, 'gamification-badge-collection.scss'));
});

test('goals scopes page gaps, glass offsets and the sheet safe area to their respective layouts', async () => {
    const page = join(app, 'features/goals/pages/goals-page');
    const editor = join(app, 'features/goals/pages/goals-editor');
    const outer = 'gap: var(--fd-space-page-card-gap);';
    const glass = 'inset: var(--glass-top) 0 var(--glass-bottom);';
    const sheet = 'padding-bottom: calc(var(--fd-space-card-content-gap) + var(--safe-area-bottom));';
    const rejected = ['inset: 14% 0 15%;', 'gap: var(--fd-space-goals-row-gap);'];
    await checkSpacingCases(`${page}.scss`, [outer], [glass, sheet, ...rejected]);
    await checkSpacingCases(join(editor, 'goals-editor.scss'), [outer], [glass, sheet, ...rejected]);
    await checkSpacingCases(join(editor, 'goals-side-cards.scss'), [glass], [outer, sheet, ...rejected]);
    await checkSpacingCases(join(editor, 'goals-balance-actions.scss'), [sheet], [outer, glass, ...rejected]);
    await checkSpacingCases(join(editor, 'goals-nutrition-card.scss'), [], [outer, glass, sheet, ...rejected]);
    await checkPageContainer(`${page}.html`);
});

test('goals allows negative card padding and inline gap only on their matching margin axes', async () => {
    const editor = join(app, 'features/goals/pages/goals-editor');
    const horizontal = 'calc(0px - var(--fd-space-card-padding-x))';
    const vertical = 'calc(0px - var(--fd-space-card-inline-gap))';
    await checkSpacingCases(
        join(editor, 'goals-cycling-row.scss'),
        [`margin-inline: ${horizontal};`],
        [`margin-inline: ${vertical};`, `margin: ${horizontal};`, 'margin-inline: calc(4px - var(--fd-space-card-padding-x));'],
    );
    await checkSpacingCases(
        join(editor, '_goals-card-layout.scss'),
        [`margin-block: ${vertical};`],
        [`margin-block: ${horizontal};`, `padding-block: ${vertical};`, `margin-block: ${vertical} 2px;`],
    );
});

test('academy keeps page gaps, illustration clearance and reader geometry in their own layouts', async () => {
    const pages = join(app, 'features/lessons/pages');
    const list = join(pages, 'list/lessons-list-page');
    const detail = join(pages, 'detail/lesson-detail-page');
    const sections = join(pages, 'detail/lesson-detail-sections');
    const outer = 'gap: var(--fd-space-page-card-gap);';
    const art = 'padding-inline-end: calc(var(--reader-art-width) + var(--fd-space-card-item-gap));';
    const anchor = ['margin-inline-start: var(--reader-offset-inline);', 'padding-inline-start: var(--reader-extension);'];
    const track = ['inset: var(--reader-track-offset) 0;', 'row-gap: var(--reader-track-space);'];
    const rejected = ['inset-block-start: var(--fd-space-md);', 'gap: var(--fd-space-lesson-gap);'];
    await checkSpacingCases(`${list}.scss`, [], [outer, art, ...anchor, ...track, ...rejected]);
    await checkSpacingCases(`${detail}.scss`, [outer], [art, ...anchor, ...track, ...rejected]);
    await checkSpacingCases(join(pages, 'detail/_lesson-reader-layout.scss'), [outer, art], [...anchor, ...track, ...rejected]);
    await checkSpacingCases(
        join(sections, 'lesson-detail-content/lesson-detail-content.scss'),
        [...anchor, ...track],
        [outer, art, ...rejected],
    );
    await checkSpacingCases(join(sections, 'lesson-reader-settings/lesson-reader-settings.scss'), anchor, [
        outer,
        art,
        ...track,
        ...rejected,
    ]);
    for (const page of [list, detail]) {
        await checkPageContainer(`${page}.html`);
    }
});

test('academy avoids primitive spacing in filter widths, reader offsets and sticky shadows', async () => {
    const pages = join(app, 'features/lessons/pages');
    await checkTemplateSpacing(join(pages, 'list/lessons-list-sections/lessons-list-filters/lessons-list-filters.scss'));
    await checkTemplateSpacing(join(pages, 'detail/lesson-detail-page.scss'));
    await checkTemplateSpacing(join(pages, 'detail/lesson-detail-sections/lesson-detail-content/lesson-detail-content.scss'));
    await checkTemplateSpacing(join(pages, 'detail/lesson-detail-sections/lesson-reader-contents/lesson-reader-contents.scss'));
});

test('statistics limits page gaps to the report and body measurement grids', async () => {
    const statistics = join(app, 'features/statistics');
    const page = join(statistics, 'pages/statistics');
    const measures = join(statistics, 'components/statistics-body-trend-card/statistics-body-trend-card.scss');
    const trend = join(statistics, 'components/statistics-nutrition-trend-card/statistics-nutrition-trend-card.scss');
    const outer = 'gap: var(--fd-space-page-card-gap);';
    const rejected = ['--fd-space-card-padding-x: var(--fd-space-md);', 'inset-block: var(--fd-space-xs);'];
    await checkSpacingCases(`${page}.scss`, [outer], rejected);
    await checkSpacingCases(measures, [outer], rejected);
    await checkSpacingCases(trend, ['gap: var(--fd-space-card-content-gap);'], [outer, ...rejected]);
    await checkPageContainer(`${page}.html`);
});

test('privacy settings limit page and illustration offsets to their respective layouts', async () => {
    const page = join(app, 'features/profile/pages/privacy-settings/privacy-settings');
    const row = join(app, 'features/profile/components/privacy-consent-row/privacy-consent-row.scss');
    const detail = 'margin-inline-start: calc(var(--consent-art) + var(--fd-space-card-profile-gap));';
    const outer = 'margin-block-start: var(--fd-space-page-card-gap);';
    await checkSpacingCases(row, [detail], [outer, 'margin-inline: calc(-1 * var(--fd-space-xs));']);
    await checkSpacingCases(
        `${page}.scss`,
        [outer, 'margin-inline: var(--fd-layout-page-horizontal-padding);'],
        [detail, '--fd-card-density-default-padding-bottom: var(--fd-space-xxs);'],
    );
    await checkPageContainer(`${page}.html`);
});

test('daily advice and UI kit card headings share their icon and divider spacing with the card', async () => {
    const advice = join(app, 'features/dashboard/components/daily-advice-card/daily-advice-card.scss');
    const header = join(kit, 'card/fd-ui-card-heading.scss');
    const icon = 'gap: var(--fd-space-card-item-gap);';
    const primitive = 'gap: var(--fd-space-xs);';
    await checkSpacingCases(
        advice,
        [icon, 'margin-block-start: var(--fd-space-card-padding-y);', 'padding-block-start: var(--fd-space-card-padding-y);'],
        [primitive, 'padding-block-start: 6px;', 'inset-block: var(--fd-space-sm);'],
    );
    await checkSpacingCases(
        header,
        [icon, 'margin-block: calc(0px - var(--fd-space-card-section-gap));'],
        [
            primitive,
            'gap: var(--fd-space-page-card-gap);',
            'padding: 4px;',
            'inset-inline: var(--fd-space-sm);',
            'margin-block: calc(0px - var(--fd-space-sm));',
            'margin-block: calc(0px - var(--fd-space-card-item-gap));',
            'margin-block: calc(4px - var(--fd-space-card-section-gap));',
            'margin: calc(0px - var(--fd-space-card-section-gap)) 2px;',
            'gap: calc(0px - var(--fd-space-card-section-gap));',
            'padding: calc(0px - var(--fd-space-card-section-gap));',
        ],
    );
});

test('the dashboard setup card requires dashboard or card spacing tokens', async () => {
    const allowed = [
        'margin-block-end: var(--fd-space-dashboard-column-gap);',
        'gap: var(--fd-space-card-item-gap);',
        'margin-inline-end: var(--copy-clearance);',
        'padding: 0 var(--fd-space-card-inset-x);',
    ];
    const rejected = [
        'gap: var(--fd-space-xs);',
        'margin-inline-end: var(--target-width);',
        'padding: var(--fd-space-dashboard-setup-inset);',
        'padding: 0 var(--fd-space-day-summary-chart-row-gap);',
        '--fd-card-density-compact-padding-bottom: 6px;',
    ];
    await checkSpacingCases(`${setupCard}.scss`, allowed, rejected);
});

test('the dashboard setup card checks every positioned inset', async () => {
    const allowed = ['inset: 0 var(--fd-size-control-touch) 0 auto;', 'inset-block: var(--fd-space-card-inset-y) 0;'];
    const rejected = [
        'inset-inline-end: var(--fd-space-xxs);',
        'inset: auto 0 4px auto;',
        'inset-block-start: var(--target-inset);',
        'inset-inline: var(--fd-space-card-inline-gap) 4px;',
    ];
    await checkSpacingCases(`${setupCard}.scss`, allowed, rejected);
});

test('the dashboard setup template avoids primitive spacing utilities', () => checkTemplateSpacing(`${setupCard}.html`));

test('dashboard spacing keeps the grid, editor switch and meal photo count independent', async () => {
    const page = join(app, 'features/dashboard/pages');
    const block = join(page, 'dashboard-sections/dashboard-block');
    const grid = 'gap: var(--fd-space-dashboard-grid-gap);';
    const column = 'gap: var(--fd-space-dashboard-column-gap);';
    const aside = 'gap: var(--fd-space-dashboard-aside-gap);';
    const thumb = 'padding-inline: var(--switch-inset);';
    const offset = 'inset-block-start: var(--fd-space-card-inline-gap);';
    const rejected = ['inset-inline-start: var(--fd-space-xxs);', 'inset-block-start: 4px;', 'padding: 0 var(--fd-space-sm);'];
    await checkSpacingCases(
        join(page, '_dashboard-shell.scss'),
        [grid, column, '--fd-space-card-padding-x: var(--fd-space-dashboard-card-inset);'],
        [aside, thumb, ...rejected],
    );
    await checkSpacingCases(join(page, 'dashboard.scss'), [column, aside, offset], [grid, thumb, ...rejected]);
    const editor = join(block, 'dashboard-block.scss');
    await checkSpacingCases(editor, [thumb], [grid, column, aside, ...rejected]);
    assert.match(await readFile(editor, 'utf8'), /outline-offset:\s*var\(--fd-(?:space-card-[\w-]+|outline-offset)\)/);
    for (const name of ['hydration', 'fasting']) {
        const skeleton = join(page, 'dashboard-sections', `dashboard-${name}-block`, `dashboard-${name}-skeleton.scss`);
        await checkSpacingCases(skeleton, [], [thumb, grid, column, ...rejected]);
    }
    const photo = join(app, 'components/shared/meal-card/meal-thumbnail/meal-thumbnail');
    await checkSpacingCases(`${photo}.scss`, [offset], [grid, column, thumb, ...rejected]);
    await checkTemplateSpacing(`${photo}.ts`);
});

test('dashboard offers keep layout spacing out of shared content and reserve dialog tokens for consent', async () => {
    const weekly = join(app, 'components/shared/weekly-analysis-offer/weekly-analysis-offer');
    const passkey = join(app, 'features/dashboard/components/dashboard-passkey-promotion/dashboard-passkey-promotion');
    const column = 'margin-bottom: var(--fd-space-dashboard-column-gap);';
    const footer = 'gap: var(--fd-space-dialog-footer-gap);';
    const action = '--fd-button-text-padding-x: var(--fd-space-card-item-gap);';
    const rejected = ['--fd-button-text-padding-x: var(--fd-space-xs);', 'gap: var(--fd-space-page-card-gap);', 'margin: 1em 0;'];
    await checkSpacingCases(`${passkey}.scss`, [column, action], [footer, ...rejected]);
    await checkSpacingCases(`${weekly}.scss`, [action], [column, footer, ...rejected]);
    await checkSpacingCases(`${weekly}-dialog.scss`, [footer], [column, ...rejected]);
    for (const offer of [weekly, passkey]) {
        assert.doesNotMatch(await checkTemplateSpacing(`${offer}.html`), /\bfd-gap-(?!card-)/);
    }
    assert.doesNotMatch(await checkTemplateSpacing(`${weekly}-dialog.html`), /\bfd-gap-(?!card-|dialog-)/);
    await checkTemplateSpacing(`${weekly}.ts`);
    await checkTemplateSpacing(`${weekly}-dialog.ts`);
});

test('only the dashboard setup dialog shell can opt into compact dialog padding', async () => {
    const setup = join(app, 'features/dashboard/dialogs/dashboard-setup-dialog');
    const compact = '--fd-space-dialog-padding: var(--fd-space-dialog-padding-sm);';
    const allowed = ['--fd-space-dialog-header-margin-bottom: var(--fd-space-card-item-gap);'];
    const rejected = ['--fd-button-padding-x: var(--fd-space-sm);', 'inset-inline: var(--fd-space-page-card-gap);'];
    await checkSpacingCases(join(setup, 'dashboard-setup-dialog.scss'), [...allowed, compact], rejected);
    await checkSpacingCases(join(setup, 'dashboard-setup-goals.scss'), [], [compact, ...rejected]);
});

test('only the owning card can use chart and progress geometry for spacing', async () => {
    const chart = join(app, 'components/shared/day-nutrition-summary/chart/day-summary-chart.scss');
    const pulse = join(app, 'components/shared/day-nutrition-summary/pulse/day-summary-pulse.scss');
    const fasting = join(app, 'features/dashboard/components/dashboard-fasting-card/dashboard-fasting-card.scss');
    const plot = 'row-gap: var(--chart-rows);';
    const track = 'gap: var(--track-separation);';
    await checkSpacingCases(chart, [plot], [track]);
    await checkSpacingCases(fasting, [track], [plot, 'inset: 0 3px;']);
    await checkSpacingCases(pulse, [], [plot, track]);
});

test('nutrition trend geometry is limited to the range control, day and placeholder that consume it', async () => {
    const trend = join(app, 'components/shared/nutrition-weekly-trend-card');
    const skeleton = join(app, 'features/dashboard/pages/dashboard-sections/dashboard-nutrition-block/dashboard-nutrition-skeleton.scss');
    const range = 'padding: var(--range-inset) var(--fd-space-card-inset-x) var(--fd-space-card-inset-y);';
    const back = 'margin-block: var(--back-offset);';
    const legend = 'padding-inline-start: var(--legend-inset);';
    const surface = 'padding-block: calc(var(--surface-top) + var(--fd-space-card-inline-gap));';
    const metrics = ['padding-top: var(--metric-edge);', 'row-gap: var(--metric-gap);'];
    await checkSpacingCases(
        join(trend, '_nutrition-trend-layout.scss'),
        [range, '--metric-gap: var(--fd-space-card-inline-gap);'],
        ['--metric-gap: var(--fd-space-xxs);', back, legend, surface],
    );
    await checkSpacingCases(
        join(trend, 'nutrition-weekly-trend-card.scss'),
        [back, legend, 'margin-block-start: calc(var(--fd-space-card-action-sm-bottom) - var(--range-inset));'],
        [surface, ...metrics],
    );
    await checkSpacingCases(
        join(trend, 'nutrition-trend-day.scss'),
        [surface, 'inset-block: var(--surface-top) var(--surface-bottom);', 'margin-bottom: var(--metric-offset);'],
        ['inset-block: var(--surface-top) 2px;', range, back, legend],
    );
    await checkSpacingCases(skeleton, metrics, [range, back, legend, surface]);
});

test('meal rows and their placeholder share the rail gap while geometry stays scoped to its owner', async () => {
    const timeline = join(app, 'features/dashboard/components/meal-timeline');
    const skeleton = join(app, 'features/dashboard/pages/dashboard-sections/dashboard-meals-block/dashboard-meals-skeleton.scss');
    const edge = 'padding-block: var(--list-edge);';
    const rail = 'column-gap: var(--rail-gap);';
    const favorite = ['margin-inline-end: var(--favorite-offset);', 'margin-top: var(--favorite-top);'];
    await checkSpacingCases(
        join(timeline, '_meal-timeline-layout.scss'),
        [edge, '--rail-gap: calc(var(--fd-space-card-item-gap) + var(--fd-space-card-tight-gap));'],
        ['--rail-gap: var(--fd-space-xs);', ...favorite],
    );
    for (const filename of [join(timeline, 'meal-timeline.scss'), skeleton]) {
        await checkSpacingCases(filename, [rail], [edge, ...favorite]);
    }
    await checkSpacingCases(join(timeline, 'meal-timeline-entry/meal-timeline-entry.scss'), favorite, [edge, rail]);
    await checkSpacingCases(join(timeline, 'meal-timeline-details/meal-timeline-details.scss'), [], [edge, rail, ...favorite]);
});

test('the cycle week and quick editor use shared spacing for markers and control overrides', async () => {
    const cycle = join(app, 'features/dashboard/components/cycle-summary-card');
    const illustration = 'margin-block: var(--illustration-offset);';
    const label = '--fd-space-textarea-label-inset-block: var(--label-center);';
    await checkSpacingCases(
        join(cycle, 'cycle-summary-card.scss'),
        [illustration, 'inset-block-end: var(--fd-space-card-tight-gap);', '--fd-button-text-padding-x: var(--fd-space-card-section-gap);'],
        [label, 'inset-block-end: var(--fd-space-micro);', '--fd-button-text-padding-x: var(--fd-space-sm);'],
    );
    await checkSpacingCases(
        join(cycle, 'cycle-quick-check.scss'),
        [
            label,
            '--fd-space-textarea-padding: var(--fd-space-card-item-gap);',
            '--fd-space-chip-select-item-padding: 0 var(--fd-space-card-inline-gap);',
        ],
        [
            illustration,
            '--fd-space-textarea-padding: var(--fd-space-sm) var(--fd-space-xs);',
            '--fd-space-chip-select-gap: var(--fd-space-xxs);',
        ],
    );
    await checkSpacingCases(join(cycle, '_cycle-layout.scss'), [], [illustration, label]);
});

test('only the energy ruler accepts local track coordinates and still checks control spacing', async () => {
    const energy = join(app, 'features/dashboard/components/tdee-insight-card');
    const layout = join(energy, '_tdee-layout.scss');
    const track = 'inset: 2.7rem 0.15rem auto;';
    const offset = 'margin-inline: var(--settings-offset);';
    const button = '--fd-button-text-padding-x: var(--fd-space-card-inline-gap);';
    const primitive = '--fd-button-text-padding-x: var(--fd-space-xxs);';
    await checkSpacingCases(join(energy, 'tdee-insight-card.scss'), [offset, button], [track, primitive]);
    await checkSpacingCases(join(energy, 'tdee-balance.scss'), [track, button], [offset, primitive, 'padding-top: 8px;']);
    for (const filename of [join(energy, 'tdee-tracking.scss'), layout]) {
        await checkSpacingCases(filename, ['inset: 0;', button], [track, offset, primitive]);
    }
});

test('energy tracking and detail host classes use shared spacing', async () => {
    const energy = join(app, 'features/dashboard/components/tdee-insight-card');
    await checkTemplateSpacing(join(energy, 'tdee-tracking-note.ts'));
    await checkTemplateSpacing(join(energy, 'tdee-insight-card-details/tdee-insight-card-details.ts'));
});

test('weight and waist measurements keep insets and button spacing on the card scale', async () => {
    const trend = join(app, 'features/dashboard/components/weight-trend-card');
    const skeleton = join(app, 'features/dashboard/pages/dashboard-sections/dashboard-trend-block/dashboard-measurement-skeleton.scss');
    for (const filename of [join(trend, 'weight-trend-card.scss'), join(trend, 'measurement-chart.scss'), skeleton]) {
        await checkSpacingCases(
            filename,
            ['inset: 0;', 'inset-block-start: var(--fd-space-card-action-top);', '--fd-button-padding-x: var(--fd-space-card-item-gap);'],
            ['inset: 0 var(--fd-space-xs);', 'inset-block-start: 4px;', '--fd-button-padding-x: var(--fd-space-sm);'],
        );
    }
});

test('the water portion editor can balance its focus underline without deriving preset gaps from the border', async () => {
    const water = join(app, 'features/dashboard/components/hydration-card');
    const underline = ['padding: 0 0 var(--fd-border-width-emphasis);', 'padding-block-end: var(--fd-border-width-strong);'];
    await checkSpacingCases(
        join(water, 'hydration-portion/hydration-portion.scss'),
        [...underline, 'gap: var(--fd-space-card-action-gap);'],
        [
            '--portion-gap: calc(var(--fd-space-card-inline-gap) + var(--fd-border-width));',
            'gap: var(--portion-gap);',
            '--fd-button-gap: var(--fd-space-xxs);',
        ],
    );
    await checkSpacingCases(join(water, 'hydration-card.scss'), ['padding: inherit;'], underline);
});

test('profile cards use shared spacing and keep control geometry scoped to its owner', async () => {
    const padding = 'padding: var(--fd-space-card-padding-y) var(--fd-space-card-padding-x);';
    const links = ['padding-inline: var(--link-padding);', 'margin-inline: var(--link-offset);'];
    const divider = 'inset-inline-start: var(--link-divider-offset);';
    const action = 'margin-inline-start: var(--action-offset);';
    const metrics = [
        'margin-inline: calc(var(--fd-space-card-inline-gap) - var(--metric-item-padding));',
        'margin-inline: var(--metric-item-offset);',
        'row-gap: var(--metrics-field-gap);',
        '--fd-space-control-affix-padding-x: var(--fd-size-control-xxs);',
    ];
    const rejected = [
        'padding: var(--fd-space-md) var(--fd-space-lg);',
        'padding-inline: 0 6px;',
        'gap: var(--fd-space-sm);',
        '--fd-space-card-padding-y: var(--fd-space-xxs);',
        '--fd-card-density-default-padding-bottom: 4px;',
    ];
    const offsets = ['inset-block-start: 6px;', 'inset-inline-end: var(--fd-space-xxs);'];
    await checkSpacingCases(
        join(profile, 'profile-cover/profile-cover.scss'),
        [padding, ...links, divider],
        [...rejected, ...offsets, action, ...metrics],
    );
    await checkSpacingCases(
        join(profile, 'profile-cover/profile-completion.scss'),
        [padding, action],
        [...rejected, ...offsets, ...links, divider, ...metrics],
    );
    await checkSpacingCases(
        join(profile, 'comparison-widgets/profile-metrics.scss'),
        [padding, ...metrics],
        [...rejected, ...links, action],
    );
    await checkSpacingCases(
        join(profile, 'comparison-widgets/user-manage-comparison-widgets.scss'),
        [padding],
        [...rejected, ...links, action, ...metrics],
    );
});

test('profile completion reserves a line, the shared gap and a touch target while loading', async () => {
    const source = await readFile(join(profile, 'profile-cover/profile-completion.scss'), 'utf8');
    const loading = source.match(/\.cover__loading\s*\{[^{}]*min-height:\s*([^;]+);/)?.[1];
    assert.equal(loading, 'calc(1lh + var(--fd-space-card-tight-gap) + var(--fd-size-control-touch))');
});

test('profile dialogs keep the shared action gap in the footer and card spacing inside the form', async () => {
    const dialogs = join(app, 'features/profile/dialogs');
    for (const name of ['change-password-dialog', 'telegram-disconnect-dialog', 'privacy-consent-dialog']) {
        const template = await readFile(join(dialogs, name, `${name}.html`), 'utf8');
        const footer = template.match(/<[^>]*\bfdUiDialogFooter\b[^>]*>/)?.[0];
        assert.ok(footer, name);
        assert.deepEqual(footer.match(/\bfd-gap-[\w-]+/g), ['fd-gap-dialog-footer'], name);
    }
    await checkSpacingCases(
        join(dialogs, 'profile-dialog.scss'),
        ['margin: 0;', 'gap: var(--fd-space-card-section-gap);', 'inset-block-start: var(--fd-space-card-inline-gap);'],
        ['inset-inline-end: 8px;', 'margin: 1em 0;', 'gap: var(--fd-space-page-card-gap);', 'margin-inline: var(--action-offset);'],
    );
});

test('settings keep selection marks on the card grid and reserve icon indentation for sessions', async () => {
    const indent = 'padding-inline-start: calc(var(--fd-size-icon-md) + var(--fd-space-card-section-gap));';
    const inset = 'inset-inline-end: var(--fd-space-card-item-gap);';
    const rejected = ['inset-block-start: 6px;', 'inset-inline-end: var(--fd-space-sm);', '--fd-button-padding-x: var(--fd-space-xs);'];
    for (const section of ['appearance-samples', 'locale-choices']) {
        await checkSpacingCases(join(profile, section, `${section}.scss`), [inset], [...rejected, indent]);
    }
    await checkSpacingCases(join(profile, 'security-card/user-manage-active-sessions.scss'), [indent], rejected);
});

test('profile and settings grids use the shared gap between peer cards', async () => {
    await checkTemplateSpacing(join(profile, 'comparison-widgets/user-manage-comparison-widgets.html'));
    const template = await readFile(join(profile, 'comparison-widgets/user-manage-comparison-widgets.html'), 'utf8');
    const classes = [...template.matchAll(/\bclass="([^"]+)"/g)].map(match => match[1].split(/\s+/));
    for (const container of ['profile-comparison', 'settings']) {
        const grid = classes.find(names => names.includes(container));
        assert.deepEqual(
            grid?.filter(name => name.startsWith('fd-gap-')),
            ['fd-gap-page-card'],
            container,
        );
    }
});

test('card spacing is defined once without widget-specific theme aliases', async () => {
    assert.doesNotMatch(tokens, /--fd-space-fasting-[\w-]+:/);
    assert.doesNotMatch(
        tokens,
        /(?:--fd-(?:space|size)-)?(?:meal-(?:entry|timeline)|day-summary|daily-advice|dashboard-(?:meal|setup|fasting|nutrition|cycle|measurement|tdee|advice|widget)|nutrition-(?:weekly-)?trend|hydration|cycle-(?:summary|quick-check|tracking|journal|setup)|(?:weight|waist)-(?:trend|history)|measurement-(?:chart|entry|history|panel)|tdee)-[\w-]+:/,
    );
});

test('unrelated components retain the standard spacing rule', async () => {
    const filename = join(app, 'components/shared/fasting-panorama/fasting-panorama.scss');
    const warnings = await lintSpacing(filename, 'gap: var(--fd-space-sm);\npadding: 8px;');
    assert.deepEqual(
        warnings.map(warning => warning.line),
        [3],
    );
});

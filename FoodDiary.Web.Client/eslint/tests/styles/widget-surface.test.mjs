import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { parse } from 'postcss-scss';
import { compileString } from 'sass';
import stylelint from 'stylelint';

import { ruleName as actionsRule } from '../../../stylelint-rules/no-card-action-overrides.js';
import { ruleName as overlayRule } from '../../../stylelint-rules/no-dashboard-loading-overlay.js';
import { ruleName as emptyRule } from '../../../stylelint-rules/no-empty-state-overrides.js';
import { ruleName } from '../../../stylelint-rules/no-widget-surface-copy.js';

const app = resolve(import.meta.dirname, '../../../src/app');
const widgets = [
    ...['cycle-summary-card', 'dashboard-fasting-card', 'hydration-card', 'tdee-insight-card', 'weight-trend-card'].map(
        name => `features/dashboard/components/${name}/${name}.scss`,
    ),
    ...['day-nutrition-summary', 'nutrition-weekly-trend-card'].map(name => `components/shared/${name}/${name}.scss`),
];

test('empty-state geometry belongs to the UI kit and projected children retain their own styles', async () => {
    const code = [
        '.panel fd-ui-empty-state { display: flex; }',
        '.fd-ui-empty-state__content { gap: 0; }',
        'fd-ui-empty-state { @media (width < 400px) { block-size: 0; } }',
        '.fd-ui-empty-state--card { padding: 0; }',
        'fd-ui-empty-state[appearance="card"] { padding-top: 0; }',
        'fd-ui-empty-state { &.small { justify-content: start; } }',
        'fd-ui-empty-state { grid-row: 2; flex: 1; padding: 0; color: inherit; }',
        'fd-ui-empty-state { [fdUiEmptyIllustration] { height: auto; } }',
        '.panel:has(fd-ui-empty-state) { display: grid; }',
        '.fd-ui-empty-state-help { gap: 0; }',
        'fd-ui-empty-state > fd-ui-button { display: flex; }',
    ].join('\n');
    for (const [file, expected] of [
        ['src/app/features/dashboard/components/tdee-insight-card/tdee-insight-card.scss', [1, 2, 3, 4, 5, 6]],
        ['projects/fooddiary-admin/src/app/features/admin-features/pages/admin-features.scss', [1, 2, 3, 4, 5, 6]],
        ['projects/fd-ui-kit/src/lib/empty-state/fd-ui-empty-state.scss', []],
    ]) {
        const result = await stylelint.lint({ code, codeFilename: resolve(app, '../..', file) });
        const warnings = result.results[0].warnings.filter(item => item.rule === emptyRule);
        assert.deepEqual(
            warnings.map(item => item.line),
            expected,
            file,
        );
    }
});

test('use flush density and stack layout for complete card overrides only', async () => {
    const code = [
        '.hero { --fd-space-card-profile-padding: 0; --fd-space-card-profile-padding-mobile: 0; }',
        'fd-ui-card { --fd-card-content-height: auto; --fd-card-height: auto; }',
        '.preview { &.short { --fd-card-height: auto; --fd-card-content-height: auto; } }',
        '.other { --fd-space-card-profile-padding-mobile: 0px; --fd-space-card-profile-padding: 0; }',
        '.fd-ui-card--layout-stack { height: auto; }',
        '.fd-ui-card { &--density-flush { padding: 0; } }',
        '.art { --fd-space-card-profile-padding: 0; --fd-space-card-profile-padding-mobile: var(--fd-space-card-gap); }',
        '.box { --fd-card-height: auto; .child { --fd-card-content-height: auto; } }',
        '.fill { --fd-card-height: 100%; --fd-card-content-height: auto; }',
        '.panel { --fd-card-content-justify: flex-start; }',
        '.fd-ui-card--layout-stack-help { height: auto; }',
    ].join('\n');
    for (const file of [
        'src/app/features/dashboard/components/dashboard-setup-card/dashboard-setup-card.scss',
        'projects/fooddiary-admin/src/app/shared/sample.css',
        'projects/fd-ui-kit/src/lib/card/fd-ui-card.scss',
    ]) {
        const result = await stylelint.lint({ code, codeFilename: resolve(app, '../..', file) });
        const warnings = result.results[0].warnings.filter(item => item.rule === ruleName);
        assert.deepEqual(
            warnings.map(item => item.line),
            file.includes('fd-ui-kit') ? [] : [1, 2, 3, 4, 5, 6],
            file,
        );
    }
});

test('dashboard and shared widgets include the common surface once', async () => {
    for (const file of widgets) {
        const includes = [];
        parse(await readFile(join(app, file), 'utf8')).walkAtRules('include', rule => {
            if (rule.params === 'mixins.widget-surface') {
                includes.push(rule);
            }
        });
        assert.equal(includes.length, 1, file);
    }
});

test('Stylelint rejects copying either shared surface and existing widget mixins keep the widget variant', async () => {
    const compiled = compileString('@use "utilities"; @use "mixins"; .legacy { @include mixins.widget-surface; }', {
        loadPaths: [join(app, '../styles')],
    });
    const rules = parse(compiled.css).nodes;
    function declarations(selector) {
        const surface = rules.find(node => node.selector === selector);
        assert.ok(surface, selector);
        return surface.nodes
            .map(node => node.toString())
            .reverse()
            .join('; ');
    }
    const widget = declarations('.fd-ui-card-surface--widget');
    const standard = declarations('.fd-ui-card-surface');
    assert.equal(declarations('.legacy'), widget);
    assert.notEqual(standard, widget);
    const code = [
        '.widget { @include mixins.widget-surface; }',
        `.copy { ${widget}; }`,
        `.standard { ${standard}; }`,
        `.advice { ${widget.replace('background:', 'background: var(--illustration),')}; }`,
        '.nested { border: var(--fd-border-default); &__child { border-radius: var(--fd-radius-card); background: var(--fd-bg-card-surface); } }',
        `.different { ${standard.replace('--fd-shadow-sm', '--fd-shadow-lg')}; }`,
        '.partial { border: var(--fd-border-default); border-radius: var(--fd-radius-card); }',
        '.meal-list { border: var(--fd-border-default); border-radius: var(--fd-radius-card); background: var(--fd-bg-surface); }',
        '.report__revenue-card { padding: var(--fd-space-card-group-gap); border-radius: var(--fd-radius-lg); border: var(--fd-border-default); background-color: var(--fd-color-white); }',
        '.control { border: var(--fd-border-default); border-radius: var(--fd-radius-button); background: var(--fd-bg-surface); }',
        '.art { background: radial-gradient(red, transparent), var(--fd-bg-card-surface); }',
        '.message { border: var(--fd-border-dashed); border-radius: var(--fd-radius-card); background: var(--fd-bg-status-info); }',
        '.report { &__card { border-radius: var(--fd-radius-lg); border: var(--fd-border-default); background: var(--fd-bg-surface); } }',
        '.measures { border: var(--fd-border-default); border-radius: var(--fd-radius-card); box-shadow: var(--fd-shadow-sm); }',
    ].join('\n');
    for (const file of [
        widgets[0],
        widgets.at(-1),
        '../../projects/fooddiary-admin/src/app/features/admin-features/pages/admin-features.scss',
    ]) {
        const result = await stylelint.lint({ code, codeFilename: join(app, file) });
        const warnings = result.results[0].warnings.filter(warning => warning.rule === ruleName);
        assert.deepEqual(
            warnings.map(warning => [warning.line, warning.column]),
            [
                [2, 1],
                [3, 1],
                [4, 1],
                [6, 1],
                [8, 1],
                [9, 1],
                [13, 11],
                [14, 1],
            ],
            file,
        );
    }
});

test('only the card and surface stylesheets own internal selectors, consumers may use public properties and slots', async () => {
    const code = [
        '.fd-ui-card__header { display: none; }',
        ':host ::ng-deep fd-ui-card .fd-ui-card__content { height: auto; }',
        '.panel.fd-ui-card-surface { border: 0; }',
        '.fd-ui-card-surface--widget:hover { box-shadow: none; }',
        '.fd-ui-card { @media (width < 768px) { &__footer { margin: 0; } } }',
        'fd-ui-card { --fd-card-padding-top: var(--fd-space-card-action-top); }',
        '.panel [fdUiCardSlot="footer"] { grid-row: 2; }',
        '[fdUiCardSurface] { display: grid; }',
        '.fd-ui-card-surface-description, .fd-ui-card-title { color: inherit; }',
    ].join('\n');
    for (const [file, expected] of [
        [widgets[0], [1, 2, 3, 4, 5]],
        ['../../projects/fooddiary-admin/src/app/features/admin-features/pages/admin-features.scss', [1, 2, 3, 4, 5]],
        ['../styles/utilities.scss', []],
        ['../../projects/fd-ui-kit/src/lib/card/fd-ui-card.scss', []],
    ]) {
        const result = await stylelint.lint({ code, codeFilename: join(app, file) });
        const warnings = result.results[0].warnings.filter(item => item.rule === ruleName);
        assert.deepEqual(
            warnings.map(item => item.line),
            expected,
            file,
        );
    }
});

test('card loading geometry is private while feature placeholders can style their own contents', async () => {
    const code = [
        '.fd-ui-card__loading { display: none; }',
        ':host ::ng-deep .fd-ui-card__skeleton { position: absolute; }',
        '.fd-ui-card--loadable { position: static; }',
        '.fd-ui-card { @media (width < 768px) { &--loading-initial { opacity: 0; } } }',
        '.fd-ui-card { &--loadable { opacity: 0; } }',
        '.fd-ui-card-loading, .fd-ui-card--loadingHint { display: grid; }',
        '[fdUiCardSkeleton] .my-placeholder { display: flex; }',
        'fd-ui-card { &--loading-refreshing { color: inherit; } }',
        '.fd-ui-card--layout-frame { height: auto; }',
        '.fd-ui-card { &--layout-frame { padding: 0; } }',
        '.fd-ui-card--layout-frame-description { display: grid; }',
        'fd-ui-card[layout="frame"] { --fd-card-height: auto; }',
    ].join('\n');
    for (const [file, expected] of [
        [widgets[0], [1, 2, 3, 4, 5, 9, 10]],
        ['features/dashboard/pages/dashboard-sections/dashboard-block/dashboard-block.scss', [1, 2, 3, 4, 5, 9, 10]],
        ['../../projects/fooddiary-admin/src/app/features/admin-features/pages/admin-features.scss', [1, 2, 3, 4, 5, 9, 10]],
        ['../../projects/fd-ui-kit/src/lib/card/fd-ui-card.scss', []],
    ]) {
        const result = await stylelint.lint({ code, codeFilename: join(app, file) });
        const warnings = result.results[0].warnings.filter(item => item.rule === ruleName);
        assert.deepEqual(
            warnings.map(item => item.line),
            expected,
            file,
        );
    }
});

test('dashboard styles can target the public card element but not its private root', async () => {
    const code = [
        'fd-ui-card { --fd-card-height: auto; }',
        '.dashboard__card > .fd-ui-card { height: 100%; }',
        '.dashboard__card { > .fd-ui-card:hover { min-height: 340px; } }',
        '.fd-ui-card-footer { color: inherit; }',
        ':host ::ng-deep .body { position: relative; }',
    ].join('\n');
    for (const file of ['features/dashboard/pages/dashboard.scss', widgets[0]]) {
        const result = await stylelint.lint({ code, codeFilename: join(app, file) });
        const warnings = result.results[0].warnings.filter(item => item.rule === 'selector-disallowed-list');
        assert.deepEqual(
            warnings.map(item => item.line),
            [2, 3, 5],
            file,
        );
    }
});

test('dashboard refresh cannot cover the page, while editing can still cover a single preview', async () => {
    const code = [
        '.dashboard__refresh-overlay { display: grid; }',
        '.dashboard { &__refresh-overlay fd-ui-loader { position: sticky; } }',
        '.pending { position: absolute; inset: 0; }',
        '.veil { inset-inline: 0; position: fixed; inset-block: 0; }',
        '.mask { position: absolute; top: 0; right: 0; bottom: 0; left: 0; }',
        '.grid::after { width: 100%; height: 100%; position: absolute; }',
        '.grid { position: relative; inset: 0; }',
        '.date-field { position: absolute; width: 0; height: 0; }',
        '.indicator { position: absolute; .nested { inset: 0; } }',
    ].join('\n');
    const expected = [
        [1, 1],
        [2, 14],
        [3, 1],
        [4, 1],
        [5, 1],
        [6, 1],
    ];
    for (const [file, positions] of [
        ['dashboard.scss', expected],
        ['_dashboard-shell.scss', expected],
        ['dashboard-sections/dashboard-block/dashboard-block.scss', expected.slice(0, 3)],
    ]) {
        const codeFilename = join(app, 'features/dashboard/pages', file);
        const result = await stylelint.lint({ code, codeFilename });
        const warnings = result.results[0].warnings.filter(item => item.rule === overlayRule);
        assert.deepEqual(
            warnings.map(item => [item.line, item.column]),
            positions,
            file,
        );
    }
});

test('card refresh cannot mask ready results in client and admin pages', async () => {
    const code = [
        '.results__refresh-overlay { display: grid; }',
        '.catalog { &__loading-mask { position: absolute; } }',
        '.results[aria-busy="true"]::after { position: absolute; inset: 0; }',
        '.refreshing { position: fixed; height: 100%; width: 100%; }',
        '.preview { position: absolute; inset: 0; }',
        '.pending { position: absolute; inset-inline-end: 0; }',
    ].join('\n');
    for (const codeFilename of [
        join(app, 'features/recipes/pages/list/recipe-list.scss'),
        join(app, 'components/shared/measurement-history-chart/measurement-history-chart.scss'),
        join(app, '../../projects/fooddiary-admin/src/app/features/admin-retention/pages/admin-retention.scss'),
    ]) {
        const result = await stylelint.lint({ code, codeFilename });
        const warnings = result.results[0].warnings.filter(item => item.rule === overlayRule);
        assert.deepEqual(
            warnings.map(item => item.line),
            [1, 2, 3, 4],
            codeFilename,
        );
    }
});

test('only a complete copy of the tinted button palette is forbidden in app components', async () => {
    const border = '--fd-button-outline-border-default: transparent;';
    const background = '--fd-button-outline-background-default: var( --fd-bg-brand-tint );';
    const weight = '--fd-button-font-weight: var(--fd-font-weight-semibold);';
    const code = [
        `.partial { ${border} ${weight} }`,
        `.copy { ${weight} ${background} ${border} }`,
        `.nested { ${border} ${background} &__button { ${weight} } }`,
    ].join('\n');
    for (const name of ['weight-trend-card', 'cycle-summary-card']) {
        const codeFilename = join(app, 'features/dashboard/components', name, `${name}.scss`);
        const result = await stylelint.lint({ code, codeFilename });
        const warnings = result.results[0].warnings.filter(warning => warning.rule === actionsRule);
        assert.deepEqual(
            warnings.map(warning => [warning.line, warning.column]),
            [[2, 1]],
            name,
        );
    }
});

test('footer layout belongs to the shared stylesheet, while nested controls can still set their own layout', async () => {
    const code = [
        '.widget .fd-ui-card-footer--equal { display: block; }',
        '[fdUiCardFooter] { @media (max-width: 480px) { flex-wrap: wrap; } }',
        '.fd-ui-card-footer { &--end { justify-content: center; } }',
        '.fd-ui-card-footer--divided { padding-block-start: 0; }',
        '.fd-ui-card-footer button { display: flex; }',
        '.fd-ui-card-footer { .nested { align-items: center; } }',
        '.fd-ui-card-footer-label { display: block; }',
        '.fd-ui-card-footer { color: inherit; }',
    ].join('\n');
    for (const [file, expected] of [
        [widgets[0], [1, 2, 3, 4]],
        ['../styles/actions.scss', []],
    ]) {
        const result = await stylelint.lint({ code, codeFilename: join(app, file) });
        const warnings = result.results[0].warnings.filter(warning => warning.rule === actionsRule);
        assert.deepEqual(
            warnings.map(warning => warning.line),
            expected,
            file,
        );
    }
});

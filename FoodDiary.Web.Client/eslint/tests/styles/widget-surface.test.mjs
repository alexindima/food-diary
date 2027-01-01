import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { parse } from 'postcss-scss';
import stylelint from 'stylelint';

import { ruleName as actionsRule } from '../../../stylelint-rules/no-card-action-overrides.js';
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

test('Stylelint rejects a copy of the current surface while allowing partial, nested and custom styles', async () => {
    const mixins = parse(await readFile(join(app, '../styles/mixins.scss'), 'utf8'));
    const surface = mixins.nodes.find(node => node.type === 'atrule' && node.name === 'mixin' && node.params === 'widget-surface');
    assert.ok(surface);
    const declarations = surface.nodes
        .map(node => node.toString())
        .reverse()
        .join('; ');
    const code = [
        '.widget { @include mixins.widget-surface; }',
        `.copy { ${declarations}; }`,
        `.advice { ${declarations.replace('background:', 'background: var(--illustration),')}; }`,
        `.nested { ${declarations.replace('border:', '&__child { border:')}; } }`,
    ].join('\n');
    for (const file of [widgets[0], widgets.at(-1)]) {
        const result = await stylelint.lint({ code, codeFilename: join(app, file) });
        const warnings = result.results[0].warnings.filter(warning => warning.rule === ruleName);
        assert.deepEqual(
            warnings.map(warning => [warning.line, warning.column]),
            [[2, 1]],
            file,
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

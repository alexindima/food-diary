import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { parse } from 'postcss-scss';
import stylelint from 'stylelint';

import { ruleName } from '../../../stylelint-rules/no-widget-surface-copy.js';

const app = resolve(import.meta.dirname, '../../../src/app');
const widgets = [
    ...['cycle-summary-card', 'dashboard-fasting-card', 'hydration-card', 'tdee-insight-card', 'weight-trend-card'].map(
        name => `features/dashboard/components/${name}/${name}.scss`,
    ),
    ...['day-nutrition-summary', 'nutrition-weekly-trend-card'].map(name => `components/shared/${name}/${name}.scss`),
];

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

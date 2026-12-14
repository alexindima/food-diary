import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ESLint, Linter } from 'eslint';

test('localized text rejects explicit numeric precision methods but allows signal reads and events', async () => {
    const eslint = new ESLint();
    const rule = 'no-restricted-syntax';
    for (const filename of ['src/app/probe.html', 'projects/fooddiary-admin/src/app/probe.html']) {
        const { languageOptions, rules } = await eslint.calculateConfigForFile(filename);
        const config = { files: ['**/*.html'], languageOptions, rules: { [rule]: rules[rule] } };
        const lint = template => new Linter().verify(template, [config], { filename });
        const messages = lint(
            `{{ price().toFixed(2) }}
{{ amount?.toPrecision(3) }}
{{ 'PROGRESS' | translate: { percent: progress().toExponential(1) } }}`,
        );
        assert.deepEqual(
            messages.map(message => [message.ruleId, message.line]),
            [
                [rule, 1],
                [rule, 2],
                [rule, 3],
            ],
            filename,
        );
        assert.deepEqual(
            lint(`
                {{ amount() | number: '1.2-3' : locale() }} {{ toFixed() }} {{ model.toPrecision() }}
                <button (click)="save(price.toFixed(2))">{{ label() }}</button>
            `),
            [],
            filename,
        );
    }
});

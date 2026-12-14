import assert from 'node:assert/strict';
import { test } from 'node:test';

import templateParser from '@angular-eslint/template-parser';
import { ESLint, Linter } from 'eslint';

import noIndexTrackForEditableRows from '../../rules/templates/no-index-track-for-editable-rows.js';

function messages(source) {
    const config = [
        {
            files: ['**/*.html'],
            languageOptions: { parser: templateParser },
            plugins: { local: { rules: { 'no-index-track-for-editable-rows': noIndexTrackForEditableRows } } },
            rules: { 'local/no-index-track-for-editable-rows': 'error' },
        },
    ];
    return new Linter().verify(source, config, { filename: 'fixture.html' });
}

test('reports the index expression once per editable or draggable loop', () => {
    for (const body of [
        '<div cdkDrag></div>',
        '<div [cdkDrag]="enabled"></div>',
        '@if (editing) { <section><input [formField]="row.name" /><input [formField]="row.amount" /></section> }',
    ]) {
        const template = `@for (row of rows; track $index) { ${body} }`;
        const findings = messages(template);
        assert.deepEqual(
            findings.map(finding => finding.messageId),
            ['unstableRow'],
            template,
        );
        const [finding] = findings;
        assert.equal(template.slice(finding.column - 1, finding.endColumn - 1), '$index');
    }
});

test('recognizes the index alias and assigns controls only to the closest loop', () => {
    const template = `@for (day of days; track $index) {
        @for (meal of day.meals; track (position); let position = $index) { <input [formField]="meal.amount" /> }
    }`;
    const findings = messages(template);
    assert.deepEqual(
        findings.map(finding => finding.messageId),
        ['unstableRow'],
    );
    assert.equal(findings[0].line, 2);
});

test('allows stable form fields, row IDs, and index tracking in unrelated loops', () => {
    for (const template of [
        '@for (row of rows; track row.id) { <div cdkDrag></div> }',
        '@for (row of form.rows; track row) { <input [formField]="row.name" /> }',
        '@for (row of rows; track row.$index) { <div cdkDrag></div> }',
        '@for (row of rows; track $index) { <span>{{ row }}</span> }',
        '@for (row of rows; track $index) { <div [attr.formField]="row" cdkDragHandle></div> }',
        '@for (row of rows; track $index) { @for (cell of row; track cell) { <input [formField]="cell" /> } }',
        '@for (row of rows; track $index) { <span>{{ row }}</span> } @empty { <input [formField]="form.other" /> }',
    ]) {
        assert.deepEqual(messages(template), [], template);
    }
});

test('enables the rule for editable rows in both applications', async () => {
    const eslint = new ESLint();
    for (const path of ['src/app/app.html', 'projects/fooddiary-admin/src/app/app.html']) {
        const config = await eslint.calculateConfigForFile(path);
        assert.deepEqual(config.rules['local/no-index-track-for-editable-rows'], [2], path);
    }
});

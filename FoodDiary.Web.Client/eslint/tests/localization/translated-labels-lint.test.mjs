import assert from 'node:assert/strict';
import { test } from 'node:test';

import parser from '@angular-eslint/template-parser';
import { ESLint, Linter } from 'eslint';

import noUntranslatedLabel from '../../rules/localization/no-untranslated-label.js';

const rule = 'local/no-untranslated-label';

function check(template) {
    const config = {
        files: ['**/*.html'],
        languageOptions: { parser },
        plugins: { local: { rules: { 'no-untranslated-label': noUntranslatedLabel } } },
        rules: { [rule]: 'error' },
    };
    return new Linter().verify(template, [config], { filename: 'labels.html' }).map(message => message.messageId);
}

test('reports accessible labels in plain attributes and literal Angular bindings', () => {
    assert.deepEqual(
        check(`
        <img alt="Avatar" />
        <input placeholder="Имя" />
        <p role="status" aria-label="Loading"></p>
        <button [attr.aria-label]="'Open'"></button>
        <fd-ui-button [ariaLabel]="'Save'" />
        <span title="Info"></span>
    `),
        Array(6).fill('untranslated'),
    );
});

test('allows decorative images, brands, translated inputs, symbols and identifiers', () => {
    assert.deepEqual(
        check(`
        <img alt="" />
        <img alt="Food Diary" />
        <input placeholder="0.0" aria-labelledby="input-label" />
        <div title="Open Food Facts" aria-describedby="input-description"></div>
        <button [attr.aria-label]="'BUTTON.SAVE' | translate"></button>
        <fd-ui-button [ariaLabel]="label()" />
        <img [alt]="description ?? ''" />
        <div [attr.title]="null"></div>
    `),
        [],
    );
});

test('checks displayed branches and text around interpolations without inspecting signals or translation keys', () => {
    assert.deepEqual(
        check(`
            <fd-ui-button [disabledReason]="loading() ? 'Loading more items.' : null" />
            <img [alt]="title() || 'entity image'" />
            <input [placeholder]="(label() ?? 'Поиск')" />
            <img [alt]="\`Photo of \${name()}\`" />
            <span>Б {{ protein() }} · Ж {{ fat() }} г</span>
            <span>{{ busy() ? 'Wait' : ('DONE' | translate) }}</span>
        `),
        ['untranslated', 'untranslated', 'untranslated', 'untranslated', 'untranslatedText', 'untranslatedText'],
    );
    assert.deepEqual(
        check(`
            <input [placeholder]="floating() ? null : 'HH:mm'" />
            <img [alt]="title() || ('IMAGE' | translate)" />
            <fd-ui-button [disabledReason]="status() === 'busy' ? ('LOADING' | translate) : null" />
            <span>{{ created() | date: 'HH:mm' }} UTC</span>
            <span>{{ 'TITLE' | translate }} · Δ {{ amount() }}</span>
            <span>{{ displayFor('name') }}</span>
        `),
        [],
    );
});

test('the client, admin and UI kit all check localized labels', async () => {
    const eslint = new ESLint();
    for (const file of ['src/app/probe.html', 'projects/fooddiary-admin/src/app/probe.html', 'projects/fd-ui-kit/src/lib/probe.html']) {
        const { rules } = await eslint.calculateConfigForFile(file);
        assert.equal(rules[rule]?.[0], 2, file);
    }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

import templateParser from '@angular-eslint/template-parser';
import { ESLint, Linter } from 'eslint';

import requireDateDisplayPipe from '../../rules/localization/require-date-display-pipe.js';

function messages(source, application = 'admin') {
    const config = [
        {
            files: ['**/*.html'],
            languageOptions: { parser: templateParser },
            plugins: { local: { rules: { 'require-date-display-pipe': requireDateDisplayPipe } } },
            rules: { 'local/require-date-display-pipe': ['error', application] },
        },
    ];
    return new Linter().verify(source, config, { filename: 'fixture.html' }).map(message => message.messageId);
}

test('requires a policy-specific pipe for visible dates', () => {
    for (const template of [
        '{{ user.createdOnUtc }}',
        '<time>{{ user?.createdOnUtc ?? fallbackDate }}</time>',
        `<div [attr.aria-label]="model().createdOnUtc"></div>`,
        `{{ hasResult ? item['publishedAt'] : formattedLabel }}`,
        `{{ 'DESCRIPTION' | translate: { when: appointmentDate() } }}`,
    ]) {
        assert.deepEqual(messages(template), ['pipeRequired'], template);
    }

    assert.deepEqual(messages('{{ user.createdOnUtc | date }}'), ['wrongPipe']);
    assert.deepEqual(messages('{{ user.createdOnUtc | userDateTime }}'), ['wrongPipe']);
    assert.deepEqual(messages('{{ user.createdOnUtc | adminUtcDateTime }}', 'diary'), ['wrongPipe']);
});

test('allows policy pipes, calendar controls, and machine-readable dates', () => {
    assert.deepEqual(messages(`<time [attr.datetime]="registeredAtUtc">{{ registeredAtUtc | adminUtcDateTime }}</time>`), []);
    assert.deepEqual(messages('{{ monthStartDate | adminCalendarDate }}'), []);
    assert.deepEqual(messages('{{ day.date | calendarDate }}', 'diary'), []);
    assert.deepEqual(messages('<fd-ui-date-input [value]="fromDate" [maxDate]="today()" />', 'diary'), []);
    assert.deepEqual(messages('@if (selectedDate) { {{ label }} }'), []);
});

test('the workspace enables the rule for both applications and leaves shared calendar templates scoped separately', async () => {
    const eslint = new ESLint();
    const rule = 'local/require-date-display-pipe';
    for (const [path, policy] of [
        ['projects/fooddiary-admin/src/app/app.html', 'admin'],
        ['src/app/app.html', 'diary'],
    ]) {
        assert.deepEqual((await eslint.calculateConfigForFile(path)).rules[rule], [2, policy]);
    }
    assert.equal(
        (await eslint.calculateConfigForFile('projects/fd-ui-kit/src/lib/date-input/fd-ui-date-input.html')).rules[rule],
        undefined,
    );
});

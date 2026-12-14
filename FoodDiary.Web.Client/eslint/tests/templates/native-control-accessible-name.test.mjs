import assert from 'node:assert/strict';
import { test } from 'node:test';

import parser from '@angular-eslint/template-parser';
import { ESLint, Linter } from 'eslint';

import rule from '../../rules/templates/native-control-accessible-name.js';

const id = 'local/native-control-accessible-name';

function check(template) {
    const config = {
        files: ['**/*.html'],
        languageOptions: { parser },
        plugins: { local: { rules: { 'native-control-accessible-name': rule } } },
        rules: { [id]: 'error' },
    };
    return new Linter()
        .verify(template, [config], { filename: 'form.html' })
        .map(({ messageId, line, column }) => [messageId, line, column]);
}

test('native icon buttons need a name when the icon is decorative', () => {
    assert.deepEqual(
        check(`<button><fd-ui-icon name="close" /></button>
  <button aria-label=""><fd-ui-icon name="schedule" [decorative]="true" /></button>`),
        [
            ['button', 1, 1],
            ['button', 2, 3],
        ],
    );
    assert.deepEqual(
        check(`
        <button [attr.aria-label]="label()"><fd-ui-icon name="close" /></button>
        <button aria-labelledby="title"><fd-ui-icon name="close" /></button>
        <button><fd-ui-icon name="close" /> {{ label() }}</button>
        <button><fd-ui-icon name="close" [decorative]="false" [ariaLabel]="label()" /></button>
        <button><fd-ui-icon name="close" /> Close</button>
    `),
        [],
    );
});

test('label association matches a static or bound id in either document order', () => {
    assert.deepEqual(check('<input [id]="fieldId"><label for="fieldId">Time</label>'), [['field', 1, 1]]);
    assert.deepEqual(
        check(`<label for="other">Time</label><input id="time" type="time">
<input type="time">
<textarea [attr.aria-label]="null"></textarea>`),
        [
            ['field', 1, 32],
            ['field', 2, 1],
            ['field', 3, 1],
        ],
    );
    assert.deepEqual(
        check(`
        <label for="a">Name</label><input id="a">
        <input [id]="id()"><label [attr.for]="id()">Value</label>
        <textarea [attr.aria-label]="description()"></textarea>
        <select aria-labelledby="title"></select>
        <input type="hidden"><input type="file">
    `),
        [],
    );
});

test('the rule is active on UI kit templates', async () => {
    const config = await new ESLint().calculateConfigForFile('projects/fd-ui-kit/src/lib/button/probe.html');
    assert.equal(config.rules[id][0], 2);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

import parser from '@angular-eslint/template-parser';
import { Linter } from 'eslint';

import { createTemplateLinter } from '../../../quality/modern-web-guidance/source.mjs';
import actionOrientedEventHandlers from '../../rules/templates/action-oriented-event-handlers.js';
import fdPageContainerStructure from '../../rules/templates/fd-page-container-structure.js';
import fdUiButtonAccessibleName from '../../rules/templates/fd-ui-button-accessible-name.js';
import fdUiDisabledReason from '../../rules/templates/fd-ui-disabled-reason.js';
import formRequiresFormRoot from '../../rules/templates/form-requires-form-root.js';
import noLabelWrappedControl from '../../rules/templates/no-label-wrapped-control.js';

function lint(rule, template) {
    const config = {
        files: ['**/*.html'],
        languageOptions: { parser },
        plugins: { local: { rules: { probe: rule } } },
        rules: { 'local/probe': 'error' },
    };
    const messages = new Linter().verify(template, [config], { filename: 'probe.html' });
    return messages.map(message => {
        assert.equal(message.ruleId, 'local/probe', message.message);
        return message.messageId;
    });
}

test('checks generic handler names inside event expressions while leaving receiver methods and bindings alone', () => {
    assert.deepEqual(
        lint(actionOrientedEventHandlers, '<button (click)="openCard(); card.handleOpen()" [title]="handleTitle()"></button>'),
        [],
    );
    assert.deepEqual(lint(actionOrientedEventHandlers, '<button (click)="ready() ? dispatch(handleOpen()) : onClick()"></button>'), [
        'genericEventHandler',
        'genericEventHandler',
    ]);
});

test('checks direct page children across control flow, templates and deferred placeholders', () => {
    assert.deepEqual(
        lint(
            fdPageContainerStructure,
            '<main fdPageContainer>@if (show()) { <fd-page-header /> }<ng-template><fd-page-body /></ng-template></main>',
        ),
        [],
    );
    assert.deepEqual(lint(fdPageContainerStructure, '<main [fdPageContainer]="layout()"><div><fd-page-body /></div></main>'), [
        'missingPageHeader',
        'missingPageBody',
        'unexpectedChild',
    ]);
    assert.deepEqual(
        lint(
            fdPageContainerStructure,
            '<main fdPageContainer><fd-page-header />@defer { <fd-page-body /> } @placeholder { <span>Loading</span> }</main>',
        ),
        ['unexpectedChild'],
    );
});

test('accepts static and bound formRoot on native forms', () => {
    assert.deepEqual(lint(formRequiresFormRoot, '<form [formRoot]="form"></form><form formRoot></form>'), []);
    assert.deepEqual(lint(formRequiresFormRoot, '<form [formGroup]="form"></form>'), ['missingFormRoot']);
});

test('requires explanations only on manually disabled UI kit controls', () => {
    assert.deepEqual(
        lint(
            fdUiDisabledReason,
            '<fd-ui-button [disabled]="locked()" [disabledReason]="message()" /><fd-ui-menu-item disabled hint="Read only" /><button disabled></button>',
        ),
        [],
    );
    assert.deepEqual(lint(fdUiDisabledReason, '<fd-ui-button disabled /><fd-ui-menu-item [disabled]="locked()" />'), [
        'missingDisabledReason',
        'missingDisabledReason',
    ]);
});

test('finds wrapped controls inside nested templates and accepts sibling labels', () => {
    assert.deepEqual(lint(noLabelWrappedControl, '<label for="field">Field</label><input id="field" />'), []);
    assert.deepEqual(lint(noLabelWrappedControl, '<label>Name<ng-template><span><input /></span></ng-template></label>'), [
        'wrappedControl',
    ]);
    assert.deepEqual(lint(noLabelWrappedControl, '<label><select></select></label><label><textarea></textarea></label>'), [
        'wrappedControl',
        'wrappedControl',
    ]);
});

test('distinguishes visible projected content and ariaLabel from hidden text and host aria-label', () => {
    assert.deepEqual(lint(fdUiButtonAccessibleName, '<fd-ui-button [icon]="icon()" [ariaLabel]="label()" />'), []);
    assert.deepEqual(lint(fdUiButtonAccessibleName, '<fd-ui-button icon="add"><span>{{ label() }}</span></fd-ui-button>'), []);
    assert.deepEqual(lint(fdUiButtonAccessibleName, '<fd-ui-button icon="add"><span aria-hidden="true">Add</span></fd-ui-button>'), [
        'missingName',
    ]);
    assert.deepEqual(lint(fdUiButtonAccessibleName, '<fd-ui-button icon="add" aria-label="Add" />'), ['missingName', 'hostAriaLabel']);
});

test('runs the same accessible name check in the web guidance linter', async () => {
    const ruleId = 'fd-ui-button-accessible-name';
    const linter = await createTemplateLinter([`template:${ruleId}`]);
    const [result] = await linter.lintText('<fd-ui-button icon="add" /><fd-ui-button icon="save" ariaLabel="Save" />', {
        filePath: 'probe.html',
    });
    assert.deepEqual(
        result.messages.map(message => [message.ruleId, message.messageId]),
        [[`fooddiary/${ruleId}`, 'missingName']],
    );
});

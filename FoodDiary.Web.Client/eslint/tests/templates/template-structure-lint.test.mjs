import assert from 'node:assert/strict';
import { test } from 'node:test';

import parser from '@angular-eslint/template-parser';
import { ESLint, Linter } from 'eslint';

import { createTemplateLinter } from '../../../quality/modern-web-guidance/source.mjs';
import actionOrientedEventHandlers from '../../rules/templates/action-oriented-event-handlers.js';
import fdPageContainerStructure from '../../rules/templates/fd-page-container-structure.js';
import fdUiButtonAccessibleName from '../../rules/templates/fd-ui-button-accessible-name.js';
import fdUiCardActions from '../../rules/templates/fd-ui-card-actions.js';
import fdUiCardHeader from '../../rules/templates/fd-ui-card-header.js';
import fdUiDisabledReason from '../../rules/templates/fd-ui-disabled-reason.js';
import fdUiEmptyState from '../../rules/templates/fd-ui-empty-state.js';
import formRequiresFormRoot from '../../rules/templates/form-requires-form-root.js';
import noLabelWrappedControl from '../../rules/templates/no-label-wrapped-control.js';

function diagnostics(rule, template) {
    const config = {
        files: ['**/*.html'],
        languageOptions: { parser },
        plugins: { local: { rules: { probe: rule } } },
        rules: { 'local/probe': 'error' },
    };
    return new Linter().verify(template, [config], { filename: 'probe.html' });
}

function lint(rule, template) {
    return diagnostics(rule, template).map(message => {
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

const page = attributes => `<main fdPageContainer
    ${attributes}>
    @if (owner()) { <fd-page-header /> }
    <fd-page-body><section class="fd-stack fd-gap-page-card" [style.padding.px]="inset()"></section></fd-page-body>
</main>`;

test('reserves density, stack and spacing classes for fdPageContainer itself', () => {
    for (const attribute of [
        'class="list fd-page-container"',
        'class="fd-stack list"',
        '[class.fd-compact-cards]="mobile()"',
        '[class.fd-gap-page-header]="ready()"',
        `[class]="'list fd-gap-page-card'"`,
        `[class]="{ 'fd-stack': ready() }"`,
        `[class]="ready() ? 'fd-compact-cards' : 'loading'"`,
    ]) {
        const messages = diagnostics(fdPageContainerStructure, page(attribute));
        assert.deepEqual(
            messages.map(m => [m.messageId, m.line, m.column]),
            [['containerClass', 2, 5]],
            attribute,
        );
    }
});

test('reserves page geometry while allowing local variants and nested layouts', () => {
    for (const attribute of [
        '[style.gap.px]="12"',
        '[style.paddingInline]="inset()"',
        '[style.max-width.rem]="60"',
        'style="color: inherit; margin: auto"',
        `[style]="{ flexDirection: 'column' }"`,
    ]) {
        assert.deepEqual(lint(fdPageContainerStructure, page(attribute)), ['containerStyle'], attribute);
    }
    assert.deepEqual(
        lint(
            fdPageContainerStructure,
            page('class="catalog" [class.catalog--guest]="!owner()" [fullHeight]="false" [style.--local-gap]="size()"'),
        ),
        [],
    );
    assert.deepEqual(lint(fdPageContainerStructure, '<aside class="fd-compact-cards fd-stack fd-gap-page-card"></aside>'), []);
});

test('reserves card header layout classes on static and bound attributes', () => {
    for (const attribute of [
        'class="custom fd-card-action-heading"',
        '[class.fd-card-stacked-heading]="interactive()"',
        `[class]="{ 'fd-card-action-heading': ready() }"`,
        `[class]="(ready() ? 'fd-card-stacked-heading' : 'loading')"`,
        `[attr.class]="['fd-card-action-heading', custom()]"`,
    ]) {
        const messages = diagnostics(fdUiCardHeader, `<header\n    ${attribute}></header>`);
        assert.deepEqual(
            messages.map(m => [m.messageId, m.line, m.column]),
            [['headerClass', 2, 5]],
            attribute,
        );
    }

    for (const attrs of [
        'fdUiCardHeader class="fd-row"',
        'fdUiCardHeader="actions" [class.fd-align-center]="centered()"',
        '[fdUiCardHeader]="layout()" class="fd-justify-between"',
    ]) {
        assert.deepEqual(lint(fdUiCardHeader, `<div ${attrs}></div>`), ['headerClass'], attrs);
    }
    assert.deepEqual(lint(fdUiCardHeader, '<h3 fdUiCardTitle class="fd-ui-card-title"></h3>'), ['titleClass']);
    assert.deepEqual(lint(fdUiCardHeader, '<h2 fdUiCardTitle="icon" class="fd-gap-card-item"></h2>'), ['titleClass']);
});

test('allows local card variants, title-only styles and independent action rows', () => {
    const template = `<header [fdUiCardHeader]="layout()" class="custom fd-min-w-0">
        <h2 fdUiCardTitle="icon" class="custom">Heading</h2>
        <div fdUiCardTitle class="fd-row"></div>
        <div class="fd-row fd-align-center fd-justify-between"></div>
    </header><div class="fd-ui-card-title"></div>`;
    assert.deepEqual(lint(fdUiCardHeader, template), []);
});

test('card actions own static and bound appearance inputs but allow behavioral and width inputs', () => {
    for (const preset of ['cardAction="tinted"', '[cardAction]="action()"']) {
        for (const input of ['appearance="compact-action"', 'size="md"', '[fill]="fill()"', '[variant]="variant()"']) {
            const messages = diagnostics(fdUiCardActions, `<fd-ui-button ${preset}\n    ${input} />`);
            assert.deepEqual(
                messages.map(m => [m.messageId, m.line, m.column]),
                [['presetInput', 2, 5]],
                input,
            );
        }
        assert.deepEqual(
            lint(fdUiCardActions, `<fd-ui-button ${preset} [fullWidth]="wide()" [loading]="saving()" [class.size]="tiny()" />`),
            [],
        );
    }
    assert.deepEqual(lint(fdUiCardActions, '<other-button cardAction="secondary" size="sm" />'), []);
});

test('only the complete primary compact outline combination maps to the outline preset', () => {
    const button = variant => `<fd-ui-button fill="outline" [size]="'sm'" appearance="compact-action" ${variant} />`;
    assert.deepEqual(lint(fdUiCardActions, button('')), ['outlineCopy']);
    assert.deepEqual(lint(fdUiCardActions, button('variant="primary"')), ['outlineCopy']);
    assert.deepEqual(lint(fdUiCardActions, button('variant="danger"')), []);
    assert.deepEqual(lint(fdUiCardActions, button('[variant]="palette()"')), []);
    assert.deepEqual(lint(fdUiCardActions, '<fd-ui-button appearance="compact-action" size="sm" />'), []);
});

test('card footers own their layout and divider while nested controls retain independent layout', () => {
    for (const attr of [
        'class="fd-row"',
        'class="custom fd-align-center"',
        '[class.fd-wrap]="wrap()"',
        `[class]="{ 'fd-justify-between': split() }"`,
        `[class]="stack() ? 'fd-ui-actions--stack' : 'fd-ui-actions'"`,
    ]) {
        assert.deepEqual(lint(fdUiCardActions, `<footer [fdUiCardFooter]="layout()" ${attr}></footer>`), ['footerClass'], attr);
    }
    assert.deepEqual(lint(fdUiCardActions, '<div class="fd-ui-card-footer--divided"></div>'), ['footerClass']);
    assert.deepEqual(lint(fdUiCardActions, '<div fdUiCardDivider></div>'), ['missingFooter']);
    assert.deepEqual(
        lint(
            fdUiCardActions,
            `<footer fdUiCardFooter="equal" [fdUiCardDivider]="divided()" class="custom">
        <div class="fd-ui-actions fd-row"><fd-ui-button cardAction="primary" /></div>
    </footer><div fdUiCardFooter></div>`,
        ),
        [],
    );
});

test('empty-state slots have a single direct owner and preserve regular icon and placeholder use', () => {
    for (const name of ['fdUiEmptyAction', 'fdUiEmptyIllustration', 'fdUiEmptyPlaceholder']) {
        const slot = `<span ${name}></span>`;
        assert.deepEqual(lint(fdUiEmptyState, slot), ['misplaced']);
        assert.deepEqual(lint(fdUiEmptyState, `<fd-ui-empty-state><div>${slot}</div></fd-ui-empty-state>`), ['misplaced']);
        const messages = diagnostics(fdUiEmptyState, `<fd-ui-empty-state>${slot}\n${slot}</fd-ui-empty-state>`);
        assert.deepEqual(
            messages.map(m => [m.messageId, m.line, m.column]),
            [['duplicate', 2, 7]],
            name,
        );
    }
    assert.deepEqual(lint(fdUiEmptyState, '<fd-ui-empty-state><img fdUiEmptyAction fdUiEmptyIllustration /></fd-ui-empty-state>'), [
        'ambiguous',
    ]);
    const state = icon => `<fd-ui-empty-state ${icon}><img fdUiEmptyIllustration /></fd-ui-empty-state>`;
    assert.deepEqual(lint(fdUiEmptyState, state('icon="calendar_today"')), ['icon']);
    assert.deepEqual(lint(fdUiEmptyState, state('[icon]="icon()"')), ['icon']);
    assert.deepEqual(lint(fdUiEmptyState, state('[icon]="null"')), []);
    assert.deepEqual(lint(fdUiEmptyState, '<fd-ui-empty-state icon="flag" message="No items" />'), []);
    assert.deepEqual(lint(fdUiEmptyState, `${state('')}${state('appearance="compact"')}`), []);
});

test('card empty states own host layout but permit local placement and actions with nested content', () => {
    for (const layout of [
        'class="fd-stack"',
        '[class.fd-row]="horizontal()"',
        "[class]=\"wide() ? 'fd-gap-card-item' : ''\"",
        'class="fd-justify-between"',
        '[style.display]="mode()"',
    ]) {
        assert.deepEqual(lint(fdUiEmptyState, `<fd-ui-empty-state [appearance]="'card'" ${layout} />`), ['layout']);
    }
    assert.deepEqual(lint(fdUiEmptyState, '<fd-ui-empty-state inlineAction />'), ['cardOnly']);
    assert.deepEqual(lint(fdUiEmptyState, '<fd-ui-empty-state appearance="compact" caption />'), ['cardOnly']);
    assert.deepEqual(lint(fdUiEmptyState, '<fd-ui-empty-state [appearance]="mode()" [inlineAction]="wide()" />'), []);
    assert.deepEqual(
        lint(
            fdUiEmptyState,
            `
        <fd-ui-empty-state appearance="card" caption inlineAction class="widget" [style.grid-row]="row()">
            <fd-emblem fdUiEmptyIllustration />
            <fd-skeleton fdUiEmptyPlaceholder />
            <fd-ui-button fdUiEmptyAction cardAction="outline"><span class="fd-row">Save</span></fd-ui-button>
        </fd-ui-empty-state>`,
        ),
        [],
    );
});

test('enforces card header, action and empty-state ownership in application and UI kit templates', async () => {
    const eslint = new ESLint();
    for (const file of [
        'src/app/features/dashboard/components/hydration-card/hydration-card.html',
        'projects/fooddiary-admin/src/app/features/admin-features/pages/admin-features.html',
        'projects/fd-ui-kit/src/lib/card/fd-ui-card.html',
    ]) {
        const config = await eslint.calculateConfigForFile(file);
        assert.equal(config.rules['local/fd-ui-card-header'][0], 2, file);
        assert.equal(config.rules['local/fd-ui-card-actions'][0], 2, file);
        assert.equal(config.rules['local/fd-ui-empty-state'][0], 2, file);
    }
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

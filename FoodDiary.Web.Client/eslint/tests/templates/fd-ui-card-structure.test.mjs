import assert from 'node:assert/strict';
import { test } from 'node:test';

import parser from '@angular-eslint/template-parser';
import { ESLint, Linter } from 'eslint';

import rule from '../../rules/templates/fd-ui-card-structure.js';

function check(template, expected = []) {
    const config = {
        files: ['**/*.html'],
        languageOptions: { parser },
        plugins: { local: { rules: { card: rule } } },
        rules: { 'local/card': 'error' },
    };
    const diagnostics = new Linter().verify(template, [config], { filename: 'probe.html' });
    assert.deepEqual(
        diagnostics.map(message => {
            assert.equal(message.ruleId, 'local/card', message.message);
            return [message.messageId, message.line, message.column];
        }),
        expected,
        template,
    );
}

test('enables the card contract in both apps and UI kit templates', async () => {
    const eslint = new ESLint();
    for (const file of [
        'src/app/features/dashboard/components/hydration-card/hydration-card.html',
        'projects/fooddiary-admin/src/app/features/admin-features/pages/admin-features.html',
        'projects/fd-ui-kit/src/lib/card/fd-ui-card.html',
    ]) {
        const config = await eslint.calculateConfigForFile(file);
        assert.equal(config.rules['local/fd-ui-card-structure'][0], 2, file);
    }
});

test('keeps simple, slotted and ordinary content independent across cards', () => {
    check(`<fd-ui-card surface="widget" layout="stack" appearance="recipe" density="compact" tone="editor">
        <header fdUiCardSlot="header" fdUiCardHeader></header>
        <fd-ui-card title="Summary" [meta]="note()">
            @if (editable()) { <button fdUiCardActions>Edit</button> }
            <footer fdUiCardSlot="footer" fdUiCardFooter></footer>
        </fd-ui-card>
        <ng-container fdUiCardSlot="footer">@if (saved()) { Saved }</ng-container>
    </fd-ui-card>
    <fd-ui-card [title]="title()" [surface]="theme()" [layout]="layout()">
        <header fdUiCardHeader></header><footer fdUiCardFooter></footer>
    </fd-ui-card>`);
});

test('requires literal header or footer selectors, including rejection of bound string literals', () => {
    for (const attr of [
        'fdUiCardSlot',
        'fdUiCardSlot="body"',
        'fdUiCardSlot="fdUiCardActions"',
        'fdUiCardSlot="{{ choice() }}"',
        '[fdUiCardSlot]="choice()"',
        '[attr.fdUiCardSlot]="choice()"',
        `[fdUiCardSlot]="'header'"`,
    ]) {
        check(`<fd-ui-card>\n<div ${attr}></div>\n</fd-ui-card>`, [['staticSlot', 2, 6]]);
    }
});

test('only permits markers on projected roots, including the sole root of a conditional', () => {
    check(`<fd-ui-card>
        @if (ready()) { @let text = label(); <header fdUiCardSlot="header">{{ text }}</header> }
        @else { <div fdUiCardSlot="header"></div> }
        @switch (mode()) { @case (1) { <footer fdUiCardSlot="footer"></footer> } }
    </fd-ui-card>`);
    for (const [prefix, suffix] of [
        ['', ''],
        ['<fd-ui-card><section>', '</section></fd-ui-card>'],
        ['<fd-ui-card>@if (ok()) { <span>Text</span>', '}</fd-ui-card>'],
        ['<fd-ui-card>@for (item of items(); track item) {', '}</fd-ui-card>'],
    ]) {
        check(`${prefix}\n<div fdUiCardSlot="footer"></div>\n${suffix}`, [['misplaced', 2, 6]]);
    }
    check('<fd-ui-card>\n<ng-template fdUiCardSlot="header" />\n</fd-ui-card>', [['misplaced', 2, 14]]);
    check('<fd-ui-card>\n<div *ngIf="ready()" fdUiCardSlot="header"></div>\n</fd-ui-card>', [['misplaced', 2, 22]]);
    check('<header fdUiCardActions></header>', [['misplaced', 1, 9]]);
});

test('prevents competing headers and duplicate projection slots in either order', () => {
    for (const input of ['title="Overview"', '[meta]="date()"', '[title]="label()"']) {
        check(`<fd-ui-card ${input}>\n<div fdUiCardSlot="header"></div></fd-ui-card>`, [['headerConflict', 2, 6]]);
    }
    for (const [first, second] of [
        ['fdUiCardActions', 'fdUiCardSlot="header"'],
        ['fdUiCardSlot="header"', 'fdUiCardActions'],
    ]) {
        check(`<fd-ui-card><div ${first}></div>\n<div ${second}></div></fd-ui-card>`, [['headerConflict', 2, 6]]);
    }
    for (const name of ['header', 'footer']) {
        check(`<fd-ui-card>@if (ready()) { <div fdUiCardSlot="${name}"></div> }\n<div fdUiCardSlot="${name}"></div></fd-ui-card>`, [
            ['duplicate', 2, 6],
        ]);
    }
    for (const marker of ['fdUiCardSlot="header"', 'fdUiCardSlot="footer"', 'fdUiCardActions']) {
        check(`<fd-ui-card><div fdUiCardSlot="header"\n${marker}></div></fd-ui-card>`, [['multipleMarkers', 2, 1]]);
    }
});

test('keeps native surfaces distinct from card inputs and allows runtime variants', () => {
    check(`<article fdUiCardSurface></article><section fdUiCardSurface="default"></section>
        <div fdUiCardSurface="widget"></div><main [fdUiCardSurface]="surface()"></main>
        <fd-ui-card surface="default" layout="fill" />`);
    for (const element of ['fd-ui-card', 'ng-template', 'ng-container', 'fd-ui-button']) {
        check(`<${element}\nfdUiCardSurface="widget"></${element}>`, [['surfaceHost', 2, 1]]);
    }
    check('<div fdUiCardSurface\n[fdUiCardSurface]="surface()"></div>', [['surfaceHost', 2, 1]]);
    check('<div [attr.fdUiCardSurface]="surface()"></div>', [['surfaceHost', 1, 6]]);
    check('<div fdUiCardSurface="profile"></div>', [['invalidValue', 1, 6]]);
    check(`<fd-ui-card\n[layout]="'grid'"\nsurface="compact" />`, [
        ['invalidValue', 2, 1],
        ['invalidValue', 3, 1],
    ]);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

import parser from '@angular-eslint/template-parser';
import { ESLint, Linter } from 'eslint';

import rule from '../../rules/templates/fd-ui-card-structure.js';

function check(template, expected = [], filename = 'probe.html') {
    const config = {
        files: ['**/*.html'],
        languageOptions: { parser },
        plugins: { local: { rules: { card: rule } } },
        rules: { 'local/card': 'error' },
    };
    const diagnostics = new Linter().verify(template, [config], { filename });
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

test('reserves surface classes for the directive and keeps the frame transparent', () => {
    check('<article class="fd-ui-card-surface"></article>', [['surfaceClass', 1, 10]]);
    check('<ol [class.fd-ui-card-surface--widget]="raised()"></ol>', [['surfaceClass', 1, 5]]);
    check('<fd-ui-card layout="frame" surface="widget" />', [['frameSurface', 1, 28]]);
    check('<section fdUiCardSurface class="fd-ui-surface"></section>', [['surfaceOverride', 1, 26]]);
    check('<div fdUiCardSurface [style.border-radius.px]="8"></div>', [['surfaceOverride', 1, 22]]);
    check('<fd-ui-card style="box-shadow: none" />', [['surfaceOverride', 1, 13]]);
    check(`<fd-ui-card layout="frame"><ol fdUiCardSurface class="results"></ol></fd-ui-card>
        <button fdUiCardSurface style="min-width: 0"></button>
        <article fdUiCardSurface [style.background-image]="art()"></article>
        <div [style.borderRadius.px]="size()"></div>`);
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

test('validates card density and keeps layout and density classes private', () => {
    for (const density of ['default', 'relaxed', 'compact', 'profile', 'flush']) {
        check(`<fd-ui-card density="${density}" [layout]="short() ? 'stack' : 'fill'" />`);
    }
    check(`<fd-ui-card [density]="density()" /><fd-ui-card [density]="compact() ? 'compact' : 'profile'" />`);
    check(`<fd-ui-card density="stack" />`, [['invalidValue', 1, 13]]);
    check(`<fd-ui-card [density]="compact() ? 'compact' : 'none'" />`, [['invalidValue', 1, 13]]);
    check('<fd-ui-card class="fd-ui-card--density-flush" />', [['cardClass', 1, 13]]);
    check('<div [class.fd-ui-card--layout-stack]="short()"></div>', [['cardClass', 1, 6]]);
});

test('only rejects complete copies of flush and stack on a single card', () => {
    check('<fd-ui-card style="--fd-space-card-profile-padding: 0; --fd-space-card-profile-padding-mobile: 0px" />', [
        ['cardPreset', 1, 13],
    ]);
    check(`<fd-ui-card [ngStyle]="{'--fd-card-height': 'auto', '--fd-card-content-height': 'auto'}" />`, [['cardPreset', 1, 13]]);
    check(`<fd-ui-card\n[style.--fd-card-height]="'auto'"\n[style.--fd-card-content-height]="'auto'" />`, [['cardPreset', 2, 1]]);
    check(`<fd-ui-card [style.--fd-space-card-profile-padding.px]="0" [style.--fd-space-card-profile-padding-mobile]="0" />`, [
        ['cardPreset', 1, 13],
    ]);
    check(`<fd-ui-card [style.--fd-card-height]="height()" [style.--fd-card-content-height]="'auto'" />
        <fd-ui-card style="--fd-space-card-profile-padding: 0"><fd-ui-card style="--fd-space-card-profile-padding-mobile: 0" /></fd-ui-card>
        <fd-ui-card [ngStyle]="{'--fd-card-height': '100%', '--fd-card-content-height': 'auto'}" />
        <fd-ui-card [class.fd-ui-card--layout-stack-help]="visible()" />
        <article fdUiCardSurface style="height:auto"></article>`);
});

const skeleton = '<ng-template fdUiCardSkeleton><span></span></ng-template>';
const content = '<ng-template fdUiCardContent>{{ result() }}</ng-template>';

test('accepts frame cards and restricts feedback to supported modes on loading cards', () => {
    for (const feedback of ['loadingFeedback="group"', 'loadingFeedback="local"', '[loadingFeedback]="mode()"']) {
        check(`<fd-ui-card layout="frame" [loading]="block.loading" ${feedback}>${skeleton}${content}</fd-ui-card>`);
        check(`<fd-ui-card\n${feedback} />`, [['feedbackWithoutLoading', 2, 1]]);
    }
    for (const feedback of ['loadingFeedback="global"', `[loadingFeedback]="grouped() ? 'group' : 'none'"`, '[loadingFeedback]="true"']) {
        check(`<fd-ui-card [loading]="block.loading"\n${feedback}>${skeleton}${content}</fd-ui-card>`, [['invalidValue', 2, 1]]);
    }
});

test('accepts lazy card bodies alongside persistent header, actions and footer slots', () => {
    for (const value of ['loading="idle"', 'loading="initial"', 'loading="refreshing"', '[loading]="state()"']) {
        check(`<fd-ui-card ${value}>
            <!-- reserve the same heading when loading -->
            @let text = title();
            @if (text) { <header fdUiCardSlot="header">{{ text }}</header> }
            @else { <header fdUiCardSlot="header">Fallback</header> }
            ${skeleton}
            <ng-template fdUiCardContent>
                @if (ready()) { <fd-ui-card [loading]="childState()">${content}${skeleton}</fd-ui-card> }
            </ng-template>
            @switch (view()) { @case ('open') { <footer fdUiCardSlot="footer"></footer> } @default {} }
        </fd-ui-card>`);
    }
    check(`<fd-ui-card [loading]="busy() ? 'refreshing' : 'idle'" title="Summary">
        @if (canEdit()) { <button fdUiCardActions>Edit</button> }
        ${content}${skeleton}
    </fd-ui-card>`);
    check('<fd-ui-card><ng-template #other /></fd-ui-card>');
});

test('requires a card state and lets the loading card own the busy attribute', () => {
    for (const value of [
        'loading',
        'loading="true"',
        'loading="loaded"',
        '[loading]="false"',
        `[loading]="'busy'"`,
        `[loading]="busy() ? 'initial' : (false)"`,
    ]) {
        check(`<fd-ui-card\n${value}>${content}${skeleton}</fd-ui-card>`, [['invalidValue', 2, 1]]);
    }
    for (const busy of ['aria-busy="true"', '[attr.aria-busy]="busy()"', '[aria-busy]="busy()"']) {
        check(`<fd-ui-card\n${busy} />`, [['busyConflict', 2, 1]]);
        check(`<fd-ui-card [loading]="state()"\n${busy}>${content}${skeleton}</fd-ui-card>`, [['busyConflict', 2, 1]]);
    }
});

test('requires exactly one distinct direct template for each loading state', () => {
    for (const partial of ['', skeleton, content]) {
        check(`<fd-ui-card\n[loading]="state()">${partial}</fd-ui-card>`, [['loadingPair', 2, 1]]);
    }
    for (const marker of ['fdUiCardContent', 'fdUiCardSkeleton']) {
        check(`<fd-ui-card loading="idle">${skeleton}${content}\n<ng-template ${marker} /></fd-ui-card>`, [['duplicate', 2, 14]]);
        check(`<fd-ui-card>\n<ng-template ${marker} /></fd-ui-card>`, [['loadingPlacement', 2, 14]]);
        check(`<section>\n<ng-template ${marker} /></section>`, [['loadingPlacement', 2, 14]]);
        check(
            `<fd-ui-card loading="idle">${skeleton}${content}<footer fdUiCardSlot="footer">\n<ng-template ${marker} /></footer></fd-ui-card>`,
            [['loadingPlacement', 2, 14]],
        );
    }
    check('<fd-ui-card loading="initial">\n<ng-template fdUiCardSkeleton fdUiCardContent /></fd-ui-card>', [['multipleMarkers', 2, 31]]);
});

test('keeps loading markers static and blocks eager children even inside conditional branches', () => {
    for (const attr of ['fdUiCardSkeleton="custom"', '[fdUiCardSkeleton]="flag()"', '[attr.fdUiCardSkeleton]="flag()"']) {
        check(`<fd-ui-card loading="initial">\n<ng-template ${attr} />${content}</fd-ui-card>`, [['loadingMarker', 2, 14]]);
    }
    check(`<fd-ui-card loading="initial">\n<div fdUiCardSkeleton></div>${content}</fd-ui-card>`, [['loadingPlacement', 2, 6]]);
    for (const eager of ['{{ title() }}', 'Text', '<button>Go</button>', '<ng-template #other />', '@if (ready()) { <span></span> }']) {
        check(`<fd-ui-card loading="idle">${skeleton}\n${eager}\n${content}</fd-ui-card>`, [['eagerBody', 2, 1]]);
    }
});

test('requires lazy page skeletons and permits extracted placeholders', () => {
    const file = 'src/app/features/goals/pages/goals-page.html';
    const shape = '<fd-page-skeleton><fd-skeleton /></fd-page-skeleton>';
    check('@if (pending()) {\n' + shape + '\n}', [['manualSkeleton', 2, 1]], file);
    check(
        '<fd-ui-card [loading]="state()"><ng-template fdUiCardSkeleton><section>' +
            shape +
            '</section></ng-template>' +
            content +
            '</fd-ui-card>',
        [],
        file,
    );
    check(shape, [], 'src/app/features/goals/pages/goals-skeleton.html');
    check(shape, [], 'src/app/components/shared/notifications-dialog/notifications-dialog.html');
});

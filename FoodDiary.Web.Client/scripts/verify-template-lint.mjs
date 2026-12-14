import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';

import { ESLint } from 'eslint';

// Separate bundled Angular compiler instances can make instanceof-based rules
// silently ignore parser nodes. Exercise real rules before trusting a green lint.
const eslint = new ESLint();

// Exercise the configured parser and Angular's type checker together. The same
// spelling can refer to a method in one scope and a signal in another.
const methodRule = 'local/no-template-method-call';
for (const path of ['src/app/probe.html', 'projects/fd-ui-kit/src/lib/probe.html', 'projects/fooddiary-admin/src/app/probe.html']) {
    const { rules } = await eslint.calculateConfigForFile(path);
    assert.equal(rules[methodRule]?.[0], 2, path);
    assert.equal(rules['@angular-eslint/template/no-call-expression']?.[0], 0, path);
}

const directory = await mkdtemp('scripts/template-method-');
const filePath = directory + '/probe.html';
try {
    await writeFile(
        directory + '/probe.ts',
        `import { Component, computed, input, linkedSignal, model, signal, viewChild } from '@angular/core';
import { form } from '@angular/forms/signals';

class Store {
    readonly price = signal(2);
    calculate() { return this.price(); }
}
@Component({ selector: 'fd-probe', templateUrl: './probe.html' })
export class Probe {
    readonly store = new Store();
    readonly count = input(1);
    readonly quantity = model(2);
    readonly priceSignal = computed(() => this.store.price() * this.count());
    readonly linked = linkedSignal(() => this.count());
    readonly nested = signal(this.linked);
    readonly editor = viewChild('editor');
    readonly fields = form(signal({ name: '' }));
    readonly rows = signal([this.store]);
    readonly callback = (value: number) => value;
    readonly ids = new Set([1]);
    readonly boundCallback = this.callback.bind(this);
    readonly nativeHas = this.ids.has.bind(this.ids);
    readonly readCount = () => this.count();
    readonly wrapped = () => (this.price());
    readonly forwarded = (n: number) => { return this.format(n); };
    readonly bound = this.format.bind(this);
    readonly boundStore = this.store.calculate.bind(this.store);
    price() { return 3; }
    format(n: number) { return String(n); }
    save() {}
}`,
    );
    const valid = `<input #editor />
{{ count() }} {{ quantity() }} {{ priceSignal() }} {{ store.price() }}
{{ linked() }} {{ nested()() }} {{ editor() }} {{ fields.name().value() }}
{{ ids.has(count()) }} {{ callback(count()) }}
{{ boundCallback(count()) }} {{ nativeHas(count()) }} {{ readCount() }} {{ 'a'.concat('b') }}
<button (click)="save(); format(price()); wrapped(); bound(count())">Save</button>
@for (item of rows(); track item.calculate()) { {{ item.price() }} }`;
    await writeFile(filePath, valid);
    const methods = async html => {
        const [result] = await eslint.lintText(html, { filePath });
        assert.equal(result.fatalErrorCount, 0, JSON.stringify(result.messages));
        return result.messages.filter(m => m.ruleId === methodRule).map(m => [m.line, m.column]);
    };
    assert.deepEqual(await methods(valid), []);
    const edited = `{{ price() }}
@if (store.calculate()) { {{ count() }} }
@for (item of rows(); track item.calculate()) { {{ item.calculate() }} }
@let label = format(price());
<div [title]="label"></div>
{{ wrapped() }}
{{ forwarded(count()) }}
{{ bound(count()) }}
{{ boundStore() }}
{{ [1, 2].concat([3]) }}
{{ rows().concat(rows()) }}`;
    assert.deepEqual(await methods(edited), [
        [1, 4],
        [2, 6],
        [3, 52],
        [4, 14],
        [4, 21],
        [6, 4],
        [7, 4],
        [8, 4],
        [9, 4],
        [10, 4],
        [11, 4],
    ]);
} finally {
    await rm(directory, { recursive: true, force: true });
}

const [script] = await eslint.lintText('try { work(); } finally { throw new Error(); }', { filePath: 'scripts/guardrail.mjs' });
assert.ok(
    script.messages.some(message => message.ruleId === 'no-unsafe-finally'),
    'Script cleanup must preserve the original failure',
);

const [switchTemplate] = await eslint.lintText("@switch (state()) { @case ('ready') { Ready } }", {
    filePath: 'src/app/template-lint-guardrail.html',
});
assert.ok(switchTemplate.messages.some(message => message.ruleId === '@angular-eslint/template/require-switch-default'));
const fixture = '<div>{{ $any(value) }}</div>' + '@if (visible) { <span>Visible</span> }'.repeat(6);
const results = await eslint.lintText(fixture, { filePath: 'src/app/template-lint-guardrail.html' });
const reportedRules = new Set(results.flatMap(result => result.messages.map(message => message.ruleId)));
for (const rule of ['@angular-eslint/template/no-any', '@angular-eslint/template/cyclomatic-complexity']) {
    if (!reportedRules.has(rule)) {
        throw new Error(`Template lint guardrail did not report ${rule}. Check the Angular ESLint compiler dependency tree.`);
    }
}
console.log('Angular template lint guardrails are active.');

const controlFixture = `import { Component, model } from '@angular/core';
import type { FormValueControl } from '@angular/forms/signals';
@Component({ template: '' })
class GuardrailControl implements FormValueControl<string | null> {
    public readonly value = model<string | null>(null);
    public reset(): void {}
}
@Component({ template: '' })
class GuardrailComponent {
    public reset(): void {}
}`;
const controlResults = await eslint.lintText(controlFixture, {
    filePath: 'projects/fd-ui-kit/src/lib/date-input/fd-ui-date-input.ts',
});
const publicResetErrors = controlResults.flatMap(result =>
    result.messages.filter(message => message.ruleId === 'local/prefer-protected-template-members'),
);
const ordinaryResetLine = controlFixture.slice(0, controlFixture.lastIndexOf('public reset')).split('\n').length;
if (publicResetErrors.length !== 1 || publicResetErrors[0].line !== ordinaryResetLine) {
    throw new Error('Signal Forms reset hooks must remain public while ordinary component internals stay protected.');
}
console.log('Signal Forms reset hook lint guardrails are active.');

const metadataFixture = `import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
@Component({
    selector: 'fd-test',
    templateUrl: './fd-ui-date-input.html',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.Eager,
})
export class TestComponent {
    protected readonly value = computed(() => 'constant');
}`;
const [metadata] = await eslint.lintText(metadataFixture, { filePath: 'projects/fd-ui-kit/src/lib/date-input/fd-ui-date-input.ts' });
for (const rule of ['prefer-standalone', 'prefer-on-push-component-change-detection', 'reactive-context-must-read-signal']) {
    assert.ok(
        metadata.messages.some(message => message.ruleId === `@angular-eslint/${rule}`),
        `Missing Angular guardrail ${rule}`,
    );
}

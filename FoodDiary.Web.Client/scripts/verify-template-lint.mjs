import assert from 'node:assert/strict';

import { ESLint } from 'eslint';

// Separate bundled Angular compiler instances can make instanceof-based rules
// silently ignore parser nodes. Exercise real rules before trusting a green lint.
const eslint = new ESLint();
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

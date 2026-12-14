import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ESLint, Linter } from 'eslint';

const eslint = new ESLint();
const lifecycleContext = '@angular-eslint/contextual-lifecycle';
const lifecyclePrototype = '@angular-eslint/require-lifecycle-on-prototype';
const lifecycleInterface = '@angular-eslint/use-lifecycle-interface';
const lifecycleRules = [lifecycleContext, lifecyclePrototype, lifecycleInterface];

async function lifecycleConfig(filename) {
    const { languageOptions, plugins, rules } = await eslint.calculateConfigForFile(filename);
    const selected = {};
    for (const rule of [...lifecycleRules, 'no-restricted-syntax', 'scope-imports/angular-lifecycle']) {
        assert.equal(rules[rule]?.[0], 2, `${rule} must be an error for ${filename}`);
        selected[rule] = rules[rule];
    }
    return [{ files: ['**/*.ts'], languageOptions: { parser: languageOptions.parser }, plugins, rules: selected }];
}

test('a service hook is invalid even after the Angular interface fix', async () => {
    const filename = 'src/app/cache.ts';
    const config = await lifecycleConfig(filename);
    const source = `import { Injectable } from '@angular/core';
@Injectable() export class Cache {
    public ngOnInit(): void { this.load(); }
}`;
    const linter = new Linter();
    const messages = linter.verify(source, config, { filename });
    assert.ok(messages.some(message => message.ruleId === 'no-restricted-syntax' && message.line === 3));
    for (const rule of [lifecycleContext, lifecycleInterface]) {
        assert.ok(
            messages.some(message => message.ruleId === rule && message.line === 3 && message.column === 12),
            rule,
        );
    }

    const result = linter.verifyAndFix(source, config, { filename });
    assert.match(result.output, /implements OnInit/);
    const remaining = new Set(result.messages.map(message => message.ruleId));
    assert.deepEqual(remaining, new Set([lifecycleContext, 'scope-imports/angular-lifecycle', 'no-restricted-syntax']));
});

test('components reject instance hooks and allow constructor initialization', async () => {
    for (const filename of ['projects/fooddiary-admin/src/app/app.ts', 'projects/fd-ui-kit/src/lib/button/fd-ui-button.ts']) {
        const config = await lifecycleConfig(filename);
        const lint = member => new Linter().verify(`@Component({}) class Page {\n    ${member}\n}`, config, { filename });
        assert.deepEqual(
            lint('public ngOnInit = () => this.load();').map(({ ruleId, line, column }) => [ruleId, line, column]),
            [[lifecyclePrototype, 2, 12]],
        );
        assert.deepEqual(lint('constructor() { this.load(); }'), []);
    }
});

test('lifecycle checks leave specs and stories outside the Angular runtime scope', async () => {
    for (const filename of ['src/app/page.spec.ts', 'projects/fd-ui-kit/src/lib/button/fd-ui-button.stories.ts']) {
        const { rules } = await eslint.calculateConfigForFile(filename);
        for (const rule of lifecycleRules) assert.equal(rules[rule], undefined, filename);
    }
});

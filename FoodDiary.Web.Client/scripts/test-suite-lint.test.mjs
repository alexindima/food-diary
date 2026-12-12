import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ESLint, Linter } from 'eslint';

const eslint = new ESLint();
const suiteTitle = 'local/no-duplicate-suite-title';
const testRules = [
    suiteTitle,
    'sonarjs/no-exclusive-tests',
    'sonarjs/no-duplicate-test-title',
    'sonarjs/no-empty-test-title',
    'sonarjs/async-test-assertions',
];

async function diagnostics(filename, source) {
    const { rules, plugins, languageOptions } = await eslint.calculateConfigForFile(filename);
    const selected = {};
    for (const rule of testRules) {
        assert.equal(rules[rule]?.[0], 2, `${rule} must be an error for ${filename}`);
        selected[rule] = rules[rule];
    }
    const config = [{ files: ['**/*.ts'], languageOptions: { parser: languageOptions.parser }, plugins, rules: selected }];
    return new Linter().verify(source, config, { filename }).map(message => message.ruleId);
}

test('Vitest suites and test cases have distinct titles, run without focus and await async assertions', async () => {
    const source = `
        import { describe, it, expect } from 'vitest';
        describe('draft', () => {});
        describe('draft', () => {
            it('saves', () => {});
            it('saves', () => {});
            it.only('updates', () => {});
            it('', () => {});
            it('loads', async () => { expect(load()).resolves.toEqual(1); });
        });`;
    assert.deepEqual((await diagnostics('src/app/fixture.spec.ts', source)).sort(), [...testRules].sort());
});

test('Playwright suites and test cases have distinct titles, run without focus and await web assertions', async () => {
    const source = `
        import { test, expect } from '@playwright/test';
        test.describe('products', () => {});
        test.describe('products', () => {
            test('saves', () => {});
            test('saves', () => {});
            test.only('updates', () => {});
            test('', () => {});
            test('loads', async ({page}) => { expect(page.locator('h1')).toBeVisible(); });
        });`;
    assert.deepEqual((await diagnostics('e2e/client-smoke/fixture.spec.ts', source)).sort(), [...testRules].sort());
});

test('suite title checks understand aliases and static template literals', async () => {
    const source = `
        import { suite as group } from 'vitest';
        group('draft', () => {});
        group(\`draft\`, () => {});`;
    assert.deepEqual(await diagnostics('projects/fd-ui-kit/src/lib/fixture.spec.ts', source), [suiteTitle]);
});

test('independent parents, computed titles, shadowed names and unrelated methods are allowed', async () => {
    const source = `
        import { describe } from 'vitest';
        describe('draft', () => { describe('saves', () => {}); });
        describe('published', () => { describe('saves', () => {}); });
        describe(\`draft \${version}\`, () => {});
        describe(\`draft \${version}\`, () => {});
        function other(describe) {
            describe('same');
            describe('same');
        }
        tool.describe('same');
        tool.describe('same');`;
    assert.deepEqual(await diagnostics('src/app/fixture.spec.ts', source), []);
});

test('test rules do not apply to production code', async () => {
    const { rules } = await eslint.calculateConfigForFile('src/app/fixture.ts');
    for (const rule of testRules) assert.equal(rules[rule]?.[0] ?? 0, 0, rule);
});

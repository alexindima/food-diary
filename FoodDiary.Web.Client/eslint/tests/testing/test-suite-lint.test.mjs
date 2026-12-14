import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { ESLint, Linter } from 'eslint';

const eslint = new ESLint();
const suiteTitle = 'local/no-duplicate-suite-title';
const subscription = 'local/no-expect-in-subscribe';
const playwrightRules = ['sonarjs/no-networkidle-wait', 'sonarjs/no-debug-commands-in-ui-tests'];
const vitestRules = [
    'sonarjs/hooks-before-test-cases',
    'sonarjs/prefer-specific-assertions',
    'sonarjs/no-incomplete-assertions',
    'sonarjs/no-trivial-assertions',
    'sonarjs/no-empty-parameterized-test-dataset',
    'sonarjs/no-duplicate-parameterized-test-case',
    'sonarjs/vitest-mock-at-module-scope',
    'sonarjs/no-skipped-tests',
];
const testRules = [
    suiteTitle,
    'sonarjs/no-exclusive-tests',
    'sonarjs/no-duplicate-test-title',
    'sonarjs/no-empty-test-title',
    'sonarjs/async-test-assertions',
];

async function diagnostics(filename, source, ruleNames = testRules) {
    const { rules, plugins, languageOptions } = await eslint.calculateConfigForFile(filename);
    const selected = {};
    for (const rule of ruleNames) {
        assert.equal(rules[rule]?.[0], 2, `${rule} must be an error for ${filename}`);
        selected[rule] = rules[rule];
    }
    const config = [{ files: ['**/*.ts'], languageOptions: { parser: languageOptions.parser }, plugins, rules: selected }];
    // SonarJS resolves the test runner from package.json above the physical file.
    return new Linter().verify(source, config, { filename: resolve(filename) }).map(message => message.ruleId);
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

test('Vitest checks assertions, setup order, data sets, mocks and skipped cases', async () => {
    const source = `
        import { beforeEach, describe, it, expect, vi } from 'vitest';
        describe('items', () => {
            it('length', () => { expect(items.length).toBe(2); });
            beforeEach(() => { setup(); });
        });
        it('missing matcher', () => { expect(result); });
        it('constant', () => { expect(true).toBe(true); });
        it.each([])('empty %s', value => expect(value).toBeDefined());
        it.each([1, 1])('duplicate %s', value => expect(value).toBeDefined());
        it('mock', () => { vi.mock('./service'); });
        it.skip('later', () => {});`;
    for (const file of [
        'src/app/fixture.spec.ts',
        'projects/fooddiary-admin/src/app/fixture.spec.ts',
        'projects/fd-ui-kit/src/lib/fixture.spec.ts',
    ]) {
        assert.deepEqual((await diagnostics(file, source, vitestRules)).sort(), [...vitestRules].sort());
    }
});

test('Playwright checks both specs and helpers for network idle waits and debug commands', async () => {
    const source = `
        import { test } from '@playwright/test';
        test('open', async ({ page }) => {
            await page.waitForLoadState('networkidle');
            await page.pause();
        });`;
    for (const file of ['e2e/client-smoke/fixture.spec.ts', 'e2e/helpers/open.ts']) {
        assert.deepEqual((await diagnostics(file, source, playwrightRules)).sort(), [...playwrightRules].sort());
    }
    const { rules } = await eslint.calculateConfigForFile('src/app/fixture.spec.ts');
    for (const rule of playwrightRules) assert.equal(rules[rule]?.[0] ?? 0, 0, rule);
});

test('Vitest-only checks leave Playwright suites alone', async () => {
    const { rules } = await eslint.calculateConfigForFile('e2e/client-smoke/fixture.spec.ts');
    for (const rule of vitestRules) assert.equal(rules[rule]?.[0] ?? 0, 0, rule);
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

test('Vitest requires observable assertions for inline subscription handlers', async () => {
    const source = `
        import { expect as check } from 'vitest';
        result$.subscribe(value => check(value).toBe(1));
        result$.subscribe({
            next(value) { check.soft(value).toBe(2); },
            error: err => check(err.status).toBe(400),
            complete: () => check(done).toBe(true),
        });`;
    for (const file of ['src/app/fixture.spec.ts', 'projects/fooddiary-admin/src/app/fixture.spec.ts']) {
        assert.deepEqual(await diagnostics(file, source, [subscription]), Array(4).fill(subscription));
    }
});

test('subscription spies, awaited results, shadowed names and other callbacks are allowed', async () => {
    const source = `
        import { expect } from 'vitest';
        result$.subscribe({ next: spy });
        expect(spy).toHaveBeenCalledWith(1);
        await expect(firstValueFrom(result$)).resolves.toBe(1);
        function helper(expect) { result$.subscribe(value => expect(value)); }
        values.forEach(value => expect(value).toBe(1));`;
    assert.deepEqual(await diagnostics('src/app/fixture.spec.ts', source, [subscription]), []);
});

test('test rules do not apply to production code', async () => {
    const { rules } = await eslint.calculateConfigForFile('src/app/fixture.ts');
    for (const rule of [...testRules, ...vitestRules, ...playwrightRules, subscription]) assert.equal(rules[rule]?.[0] ?? 0, 0, rule);
});

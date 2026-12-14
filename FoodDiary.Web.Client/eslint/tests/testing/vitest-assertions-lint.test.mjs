import assert from 'node:assert/strict';
import { test } from 'node:test';

import parser from '@typescript-eslint/parser';
import { ESLint, Linter } from 'eslint';

import noFixedTestDelay from '../../rules/testing/no-fixed-test-delay.js';
import noNullableDomAssertion from '../../rules/testing/no-nullable-dom-assertion.js';
import noOptionalDomActionBeforeNegativeAssertion from '../../rules/testing/no-optional-dom-action-before-negative-assertion.js';
import noUncheckedEveryAssertion from '../../rules/testing/no-unchecked-every-assertion.js';
import noUnsafeWaitFor from '../../rules/testing/no-unsafe-wait-for.js';

const dom = 'local/no-nullable-dom-assertion';
const sleep = 'local/no-fixed-test-delay';
const action = 'local/no-optional-dom-action-before-negative-assertion';
const every = 'local/no-unchecked-every-assertion';
const waitFor = 'local/no-unsafe-wait-for';

function lint(source) {
    const config = {
        files: ['**/*.ts'],
        languageOptions: { parser },
        plugins: {
            local: {
                rules: {
                    'no-nullable-dom-assertion': noNullableDomAssertion,
                    'no-fixed-test-delay': noFixedTestDelay,
                    'no-optional-dom-action-before-negative-assertion': noOptionalDomActionBeforeNegativeAssertion,
                    'no-unchecked-every-assertion': noUncheckedEveryAssertion,
                    'no-unsafe-wait-for': noUnsafeWaitFor,
                },
            },
        },
        rules: { [dom]: 'error', [sleep]: 'error', [action]: 'error', [every]: 'error', [waitFor]: 'error' },
    };
    return new Linter().verify(source, [config], { filename: 'fixture.spec.ts' });
}

function diagnostics(source) {
    return lint(source).map(issue => issue.ruleId);
}

test('an optional DOM lookup can be undefined even when a negated null check passes', () => {
    const issues = diagnostics(`
        import { expect as check } from 'vitest';
        check(host?.querySelector('button')).not.toBeNull();
        check.soft(root.querySelector('input')?.closest('label')).not.toBeNull();
        check(host?.querySelector('input') !== null).toBe(visible);
        check(null === host?.closest('label')).toBe(false);
    `);
    assert.deepEqual(issues, Array(4).fill(dom));
});

test('element type assertions, normalized nulls and unrelated test APIs remain valid', () => {
    const issues = diagnostics(`
        import { expect } from 'vitest';
        import { expect as check } from 'another-library';
        expect(host?.querySelector('button')).toBeInstanceOf(HTMLButtonElement);
        expect(host?.querySelector('button') ?? null).not.toBeNull();
        expect(host.querySelector(selector?.name)).not.toBeNull();
        expect(host?.closest('label')).toBeNull();
        expect(host?.name).not.toBeNull();
        check(host?.querySelector('button')).not.toBeNull();
        function helper(expect) { expect(host?.querySelector('button')).not.toBeNull(); }
    `);
    assert.deepEqual(issues, []);
});

test('DOM query assertions account for both nullable results and const bindings', () => {
    assert.deepEqual(
        diagnostics(`
        import { expect } from 'vitest';
        const field = host?.querySelector('input');
        const badge = field?.closest('.badge');
        expect(field).not.toBeNull();
        expect(badge).toBeDefined();
        expect(field !== null).toBe(true);
        expect(root.querySelector('form')).not.toBeUndefined();
    `),
        Array(4).fill(dom),
    );
    assert.deepEqual(
        diagnostics(`
        const field = host?.querySelector('input');
        function check(field) { expect(field).not.toBeNull(); }
        expect(field).toBeInstanceOf(HTMLInputElement);
        expect(field ?? null).not.toBeNull();
        const form = root.querySelector('form');
        expect(form).not.toBeNull();
        let changed = host?.querySelector('div');
        changed = element;
        expect(changed).not.toBeNull();
    `),
        [],
    );
});

test('optional DOM actions cannot silently skip a negative mock check', () => {
    assert.deepEqual(
        diagnostics(`
        import { expect as check } from 'vitest';
        host.querySelector('button')?.click();
        check(close).not.toHaveBeenCalled();
        host.querySelector('form')?.dispatchEvent(submit);
        check.soft(save).not.toHaveBeenCalledWith(item);
    `),
        [action, action],
    );
    assert.deepEqual(
        diagnostics(`
        host.querySelector('button')?.click();
        expect(close).toHaveBeenCalled();
        host.querySelector('input')?.focus();
        expect(close).not.toHaveBeenCalled();
        button?.click();
        expect(close).not.toHaveBeenCalled();
        function check(expect) {
            host.querySelector('button')?.click();
            expect(close).not.toHaveBeenCalled();
        }
    `),
        [],
    );
});

test('Angular render and stabilization calls can separate optional DOM actions from negative mock checks', () => {
    assert.deepEqual(
        diagnostics(`
        import { expect as check } from 'vitest';
        host.querySelector('button')?.click();
        fixture.detectChanges();
        check(close).not.toHaveBeenCalled();
        host.querySelector('form')?.dispatchEvent(submit);
        await fixture.whenStable();
        fixture.detectChanges();
        check.soft(save).not.toHaveBeenCalledWith(item);
        draft.form?.requestSubmit();
        await fixture.whenStable();
        check(save).not.toHaveBeenCalled();
        host.querySelector('form')?.requestSubmit();
        check(save).not.toHaveBeenCalled();
    `),
        Array(4).fill(action),
    );
    assert.deepEqual(
        diagnostics(`
        host.querySelector('button')?.click();
        fixture.detectChanges();
        reset();
        expect(close).not.toHaveBeenCalled();
        draft.form?.requestSubmit();
        await fixture.whenStable();
        expect(save).toHaveBeenCalled();
        client?.requestSubmit();
        expect(save).not.toHaveBeenCalled();
        form.requestSubmit();
        await fixture.whenStable();
        expect(save).not.toHaveBeenCalled();
    `),
        [],
    );
});

test('reports the DOM loop once when an empty query skips its Vitest assertions', () => {
    const issues = lint(`
        import { expect as check } from 'vitest';
        it('disables both fields', () => {
            check(form.ready).toBe(true);
            for (const field of root.querySelectorAll<HTMLInputElement>('input')) {
                check.soft(field.disabled).toBe(true);
                check(field).toBeDefined();
            }
        });
    `);
    assert.deepEqual(
        issues.map(({ ruleId, messageId, line, column }) => ({ ruleId, messageId, line, column })),
        [{ ruleId: every, messageId: 'emptyLoop', line: 5, column: 13 }],
    );
});

test('requires a positive size check on the same DOM snapshot before iteration', () => {
    assert.deepEqual(
        diagnostics(`
        const controls = root.querySelectorAll('input');
        expect(root.querySelectorAll('input')).toHaveLength(2);
        expect(controls).toHaveLength(0);
        for (const control of controls) expect(control.disabled).toBe(true);
        expect(controls).toHaveLength(2);
    `),
        [every],
    );
    assert.deepEqual(
        diagnostics(`
        const inputs = root.querySelectorAll('input');
        expect(inputs).toHaveLength(2);
        for (const input of inputs) expect(input.disabled).toBe(true);
        const buttons = root.querySelectorAll('button');
        expect(buttons.length).toBeGreaterThan(0);
        for (const button of buttons) expect(button).toBeDisabled();
    `),
        [],
    );
});

test('accepts a size assertion before entering a branch but keeps shadowed collections separate', () => {
    assert.deepEqual(
        diagnostics(`
        const inputs = root.querySelectorAll('input');
        expect(inputs).toHaveLength(2);
        if (locked) {
            for (const input of inputs) expect(input.disabled).toBe(true);
        }
    `),
        [],
    );
    assert.deepEqual(
        diagnostics(`
        const inputs = root.querySelectorAll('input');
        expect(inputs).toHaveLength(2);
        if (locked) {
            const inputs = other.querySelectorAll('input');
            for (const input of inputs) expect(input.disabled).toBe(true);
        }
    `),
        [every],
    );
});

test('allows non-asserting loops, shadowed names, unrelated assertions and other collections', () => {
    assert.deepEqual(
        diagnostics(`
        import { expect as check } from 'another-library';
        for (const input of root.querySelectorAll('input')) {
            input.click();
            check(input.disabled).toBe(true);
            expect(ready).toBe(true);
            expect(ready, input.name).toBe(true);
            { const input = fallback; expect(input).toBeDefined(); }
        }
        for (const row of rows) expect(row.complete).toBe(true);
        function helper(expect) {
            for (const button of root.querySelectorAll('button')) expect(button.disabled).toBe(true);
        }
    `),
        [],
    );
});

test('detects tests supported only by every() on a dynamic collection', () => {
    assert.deepEqual(
        diagnostics(`
        import { it as scenario, expect } from 'vitest';
        scenario('renders items', () => {
            expect(rows.every(row => row.visible)).toBe(true);
        });
        scenario('disables controls', () => {
            expect(inputs().every(x => x.disabled())).toBe(true);
            expect(inputs().every(x => x.readOnly())).toBe(true);
        });
    `),
        [every, every],
    );
    assert.deepEqual(
        diagnostics(`
        test('has controls', () => {
            expect(rows).toHaveLength(2);
            expect(rows.every(row => row.visible)).toBe(true);
        });
        it('checks each expected day', () => {
            for (const index of [0, 1]) { expect(days[index]).toBeDefined(); }
            expect(days.every(day => day.visible)).toBe(true);
        });
        it('checks each expected day in a callback', () => {
            days.forEach(day => expect(day.name).toBeDefined());
            expect(days.every(day => day.visible)).toBe(true);
        });
        it('has a mismatch', () => { expect(rows.every(row => row.visible)).toBe(false); });
        it('has a known shape', () => { expect(Object.values(totals).every(value => value === 0)).toBe(true); });
        it('uses fixed cases', () => { expect([1, 2].every(Boolean)).toBe(true); });
        function external(it) { it('from a separate API', () => { expect(rows.every(Boolean)).toBe(true); }); }
    `),
        [],
    );
});

test('unrelated assertions do not establish the size of a fresh DOM query, including in parameterized tests', () => {
    assert.deepEqual(
        diagnostics(`
        import { it as scenario, expect as check } from 'vitest';
        scenario('locks editing', () => {
            check(form.disabled).toBe(true);
            check(Array.from(host.querySelectorAll('input')).every(field => field.disabled)).toBe(true);
        });
        scenario.each(['save', 'delete'])('locks %s', action => {
            check(host.querySelectorAll('.row')).toHaveLength(2);
            check([...host.querySelectorAll('button')].every(button => button.disabled)).toBe(true);
        });
        scenario.each([1, 2])('renders %i items', count => {
            check(items(count).every(item => item.visible)).toBe(true);
        });
        function expectDisabled(section) {
            check(Array.from(section.querySelectorAll('button')).every(button => button.disabled)).toBe(true);
        }
    `),
        Array(4).fill(every),
    );
});

test('accepts checked DOM collections, nonempty literal arrays and unrelated each helpers', () => {
    assert.deepEqual(
        diagnostics(`
        test.each([1, 2])('disables %i buttons', count => {
            const buttons = [...host.querySelectorAll('button')];
            expect(buttons).toHaveLength(count);
            expect(buttons.every(button => button.disabled)).toBe(true);
        });
        it('locks controls', () => {
            const inputs = host.querySelectorAll('input');
            expect(inputs.length).toBeGreaterThan(0);
            expect(Array.from(inputs).every(input => input.disabled)).toBe(true);
        });
        it('contains at least one enabled button', () => {
            expect([...host.querySelectorAll('button')].every(button => button.disabled)).toBe(false);
        });
        it('includes a required button', () => {
            expect([requiredButton, ...host.querySelectorAll('button')].every(Boolean)).toBe(true);
        });
        helper.each([1])('other test API', () => {
            expect(inputs.every(Boolean)).toBe(true);
        });
        function other(expect) {
            expect(Array.from(host.querySelectorAll('input')).every(Boolean)).toBe(true);
        }
    `),
        [],
    );
});

test('requires evidence that the same mock ran before checking every call', () => {
    const issues = lint(`import { expect as check, it } from 'vitest';
it('loads', () => {
    check(other.query).toHaveBeenCalled();
    check(api.query).not.toHaveBeenCalled();
    check(api.query.mock.calls.length).toBeLessThanOrEqual(2);
    check.soft(api.query.mock.calls.every(accept)).toBe(true);
    check(api.query).toHaveBeenCalled();
});`);
    assert.deepEqual(
        issues.map(({ ruleId, messageId, line, column }) => ({ ruleId, messageId, line, column })),
        [{ ruleId: every, messageId: 'empty', line: 6, column: 5 }],
    );
    assert.deepEqual(
        diagnostics(`
        it('accepts exact calls', () => {
            expect(load).toHaveBeenLastCalledWith(1);
            expect(load.mock.calls.every(accept)).toBe(true);
        });
        function assertCalls() {
            expect(api.query).toHaveBeenCalled();
            expect(api.query.mock.calls.every(accept)).toBe(true);
        }
        it('accepts a positive lower bound', () => {
            const calls = save.mock.calls;
            expect(calls.length).toBeGreaterThan(0);
            expect(calls.every(accept)).toBe(true);
        });
    `),
        [],
    );
});

test('only calls since the latest reset can establish a nonempty mock history', () => {
    assert.deepEqual(
        diagnostics(`
        import { vi as runner } from 'vitest';
        it('clears one mock', () => {
            expect(save).toHaveBeenCalledTimes(1);
            save.mockClear();
            expect(save.mock.calls.every(accept)).toBe(true);
        });
        it('resets all mocks', () => {
            expect(save.mock.calls).not.toHaveLength(0);
            runner.resetAllMocks();
            expect(save).toHaveBeenCalledTimes(0);
            expect(save.mock.calls.every(accept)).toBe(true);
        });
        it('ignores an unrelated clear', () => {
            expect(save.mock.calls).not.toHaveLength(0);
            load.mockClear();
            expect(save.mock.calls.every(accept)).toBe(true);
        });
    `),
        [every, every],
    );
});

test('recognizes the same mock call list through a const alias in either assertion', () => {
    assert.deepEqual(
        diagnostics(`
        it('checks the original list first', () => {
            const calls = api.mock.calls;
            expect(api.mock.calls.length).toBeGreaterThan(0);
            expect(calls.every(accept)).toBe(true);
        });
        it('checks the alias first', () => {
            const calls = api.mock.calls;
            expect(calls).toHaveLength(1);
            expect(api.mock.calls.every(accept)).toBe(true);
        });
    `),
        [],
    );
});

test('distinguishes a named zero count from a nonempty collection', () => {
    assert.deepEqual(
        diagnostics(`
        const zero = 0;
        it('has no calls', () => {
            expect(api.mock.calls).toHaveLength(zero);
            expect(api.mock.calls.every(accept)).toBe(true);
        });
    `),
        [every],
    );
    assert.deepEqual(
        diagnostics(`
        const zero = 0;
        it('has calls', () => {
            expect(api).not.toHaveBeenCalledTimes(zero);
            expect(api.mock.calls.every(accept)).toBe(true);
        });
    `),
        [],
    );
});

test('checks the collection returned by a local DOM helper, including its arguments', () => {
    assert.deepEqual(
        diagnostics(`
        function buttons(root) { return Array.from(root.querySelectorAll('button')); }
        const radios = host => [...host.querySelectorAll('[role=radio]')];
        it.each([true])('checks the menu', () => {
            expect(buttons(sidebar)).toHaveLength(2);
            expect(buttons(menu).every(disabled)).toBe(true);
        });
        it('does not rely on a sibling assertion', () => {
            const items = radios(form);
            expect(items).toHaveLength(0);
            expect(items.every(disabled)).toBe(true);
        });
    `),
        [every, every],
    );
    assert.deepEqual(
        diagnostics(`
        function buttons(root) { return [...root.querySelectorAll('button')]; }
        it('checks the snapshot', () => {
            const items = buttons(menu);
            expect(items).toHaveLength(ITEM_COUNT);
            expect(items.every(disabled)).toBe(true);
        });
        it('requires a rendered option', () => {
            expect(buttons(menu).filter(enabled)).toEqual([active]);
            expect(buttons(menu).every(visible)).toBe(true);
        });
        it('ignores unrelated helpers', () => {
            const buttons = root => root.fixedOptions;
            expect(ready).toBe(true);
            expect(buttons(menu).every(visible)).toBe(true);
        });
    `),
        [],
    );
});

test('Vitest waitFor retries must not repeat clicks or HTTP responses', () => {
    assert.deepEqual(
        diagnostics(`
        import { vi as runner } from 'vitest';
        await runner.waitFor(() => getButton().click());
        await runner.waitFor(() => {
            fixture.detectChanges();
            const request = http.expectOne(url);
            expect(request.request.method).toBe('GET');
            request.flush(result);
        });
        await runner.waitFor(function () { http.expectOne(url).flush(result); });
    `),
        Array(3).fill(waitFor),
    );
});

test('a negative mock check alone cannot wait for an asynchronous operation to finish', () => {
    assert.deepEqual(
        diagnostics(`
        import { vi, expect as check } from 'vitest';
        await vi.waitFor(() => { check(save).not.toHaveBeenCalled(); });
        await vi.waitFor(() => check.soft(save).not.toHaveBeenCalledWith(item));
        await vi.waitFor(() => check(save).toHaveBeenCalledTimes(0));
    `),
        Array(3).fill(waitFor),
    );
});

test('allows readiness signals, actions outside the retry and unrelated waitFor or flush methods', () => {
    assert.deepEqual(
        diagnostics(`
        import { expect, vi } from 'vitest';
        const button = await vi.waitFor(() => { fixture.detectChanges(); return getButton(); });
        button.click();
        const request = await vi.waitFor(() => http.expectOne(url));
        request.flush(data);
        await vi.waitFor(() => {
            TestBed.tick();
            expect(done).toHaveBeenCalledOnce();
            expect(save).not.toHaveBeenCalled();
        });
        await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
        await vi.waitFor(() => scheduler.flush());
        await vi.waitFor(() => expect(() => button.click()).toBeTypeOf('function'));
        await panel.waitFor(() => button.click());
        function helper(vi) { return vi.waitFor(() => button.click()); }
        function check(expect) { return vi.waitFor(() => expect(save).not.toHaveBeenCalled()); }
    `),
        [],
    );
});

test('fixed test sleeps include const aliases, expression bodies and block bodies', () => {
    const issues = diagnostics(`
        const delay = 20;
        await new Promise<void>(resolve => setTimeout(resolve, delay));
        await new Promise(done => { window.setTimeout(done, 10); });
        await new Promise(function (done) { globalThis.setTimeout(done, 5); });
        await new Promise(resolve => setTimeout(() => resolve(), 50));
    `);
    assert.deepEqual(issues, Array(4).fill(sleep));
});

test('browser task yields, callbacks with actual work and shadowed timer APIs remain valid', () => {
    const issues = diagnostics(`
        const zero = 0;
        await new Promise(resolve => setTimeout(resolve, 0));
        await new Promise(resolve => setTimeout(resolve, zero));
        await new Promise(resolve => setTimeout(resolve));
        await new Promise(resolve => setTimeout(() => { save(); resolve(); }, 5));
        await new Promise(resolve => setTimeout(resolve, 5, payload));
        await new Promise(resolve => scheduler.setTimeout(resolve, 5));
        function helper(setTimeout) { return new Promise(done => setTimeout(done, 5)); }
        function custom(Promise) { return new Promise(done => setTimeout(done, 5)); }
    `);
    assert.deepEqual(issues, []);
});

test('the workspace enables these rules for Vitest specs only', async () => {
    const eslint = new ESLint();
    for (const file of [
        'src/app/fixture.spec.ts',
        'projects/fooddiary-admin/src/app/fixture.spec.ts',
        'src/app/fixture.ts',
        'e2e/fixture.spec.ts',
    ]) {
        const { rules } = await eslint.calculateConfigForFile(file);
        const level = file.endsWith('.spec.ts') && !file.startsWith('e2e/') ? 2 : 0;
        for (const rule of [dom, sleep, action, every, waitFor]) {
            assert.equal(rules[rule]?.[0] ?? 0, level, `${rule} in ${file}`);
        }
    }
});

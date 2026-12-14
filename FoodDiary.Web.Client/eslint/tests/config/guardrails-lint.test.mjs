import assert from 'node:assert/strict';
import { test } from 'node:test';

import parser from '@typescript-eslint/parser';
import { ESLint, Linter } from 'eslint';

import clock from '../../rules/angular/no-untracked-clock-in-computed.js';

const clockRule = 'local/no-untracked-clock-in-computed';

function lint(code) {
    const config = {
        files: ['**/*.ts'],
        languageOptions: { parser },
        plugins: { local: { rules: { 'no-untracked-clock-in-computed': clock } } },
        rules: { [clockRule]: 'error' },
    };
    const messages = new Linter().verify(code, [config], { filename: 'clock.ts' });
    return messages.map(message => message.messageId);
}

test('recognizes direct Angular computed callbacks including import aliases and namespaces', () => {
    assert.deepEqual(
        lint(`
        import { computed, computed as derive } from '@angular/core';
        import * as ng from '@angular/core';
        const age = computed(() => Date.now() - created());
        const today = derive(() => new Date().toDateString());
        const local = ng.computed(function () { return new Date(); });
    `),
        ['clock', 'clock', 'clock'],
    );
});

test('detects a readonly clock snapshot used by computed, but allows writable initial state and fixed dates', () => {
    assert.deepEqual(
        lint(`
        import { computed, signal as state } from '@angular/core';
        class Page {
            readonly today = startOfWeek(new Date());
            readonly now = Date.now();
            readonly selected = state(new Date());
            readonly fixed = new Date('2026-10-10');
            readonly closed = computed(() => this.selected() < this.today);
            readonly age = computed(() => this.now - this.fixed.getTime());
        }
    `),
        ['clock', 'clock'],
    );
});

test('follows synchronous private calls from computed without reporting the same clock twice', () => {
    assert.deepEqual(
        lint(`
        import { computed as derive } from '@angular/core';
        class Page {
            readonly today = derive(() => this.format());
            readonly other = derive(() => this.isToday());
            private format() { return this.isToday() && Date.now(); }
            private isToday() { return new Date(); }
        }
    `),
        ['clock', 'clock'],
    );
});

test('ignores deferred, unrelated and recursive helper calls without a synchronous computed read', () => {
    assert.deepEqual(
        lint(`
        import { computed } from '@angular/core';
        class Page {
            readonly action = computed(() => () => this.time());
            readonly remote = computed(() => other.time());
            readonly load = computed(() => this.loadTime());
            private async loadTime() { return new Date(); }
            private time() { return this.time() || Date.now(); }
            private later() { return () => Date.now(); }
            readonly callback = computed(() => this.later());
        }
        class Other {
            readonly now = computed(() => this.time());
            private time() { return this.clock(); }
        }
    `),
        [],
    );
});

test('only exempts actual Angular signal initializers from the snapshot check', () => {
    assert.deepEqual(
        lint(`
        import * as ng from '@angular/core';
        import { formatDate } from '@angular/common';
        class Page {
            readonly day = formatDate(new Date(), 'yyyy-MM-dd', 'en');
            readonly fake = other.signal(Date.now());
            readonly start = ng.signal(new Date());
            readonly summary = ng.computed(() => this.day + this.fake + this.start());
        }
    `),
        ['clock', 'clock'],
    );
});

test('allows date conversions, clock signals, deferred reads and shadowed bindings', () => {
    assert.deepEqual(
        lint(`
        import { computed } from '@angular/core';
        const local = computed(() => new Date(day().getTime()));
        const age = computed(() => clock() - Date.parse(created()));
        const action = computed(() => () => Date.now());
        const outside = Date.now();
        function fake(Date) { return computed(() => Date.now()); }
        function localComputed(computed) { return computed(() => new Date()); }
    `),
        [],
    );
    assert.deepEqual(lint("import { computed } from 'other'; computed(() => Date.now());"), []);
});

test('browser access respects lexical scope and TypeScript type positions', async () => {
    const eslint = new ESLint();
    const rule = 'no-restricted-globals';
    async function check(filename, code) {
        const { rules } = await eslint.calculateConfigForFile(filename);
        assert.equal(rules[rule]?.[0], 2, filename);
        const config = { files: ['**/*.ts'], languageOptions: { parser }, rules: { [rule]: rules[rule] } };
        return new Linter().verify(code, [config], { filename }).map(message => message.ruleId);
    }
    for (const file of [
        'src/app/shell/app.ts',
        'projects/fooddiary-admin/src/app/probe.ts',
        'projects/fd-ui-kit/src/lib/probe.ts',
        'projects/fd-tour/src/lib/probe.ts',
        'projects/fd-webmcp/src/lib/probe.ts',
    ]) {
        assert.deepEqual(
            await check(file, "use(window as Window, document, navigator, globalThis.localStorage, globalThis['sessionStorage']);"),
            Array(5).fill(rule),
        );
        assert.deepEqual(
            await check(
                file,
                `
                type Browser = typeof window;
                const document = inject(DOCUMENT);
                function read(window: Browser) { return window.location; }
                use(document.body, this.navigator, state.localStorage);
            `,
            ),
            [],
        );
    }
    assert.deepEqual(await check('src/app/app.config.ts', 'use(window, document);'), [rule]);
    assert.equal((await eslint.calculateConfigForFile('src/app/probe.spec.ts')).rules[rule], undefined);
});

test('TypeScript detects invalid expressions, loops, literals and DOM operations', async () => {
    const eslint = new ESLint();
    const names = [
        'no-invalid-regexp',
        'no-template-curly-in-string',
        'no-self-assign',
        'no-unmodified-loop-condition',
        'no-unsafe-optional-chaining',
        'for-direction',
        'no-unassigned-vars',
        'no-loss-of-precision',
        'no-sparse-arrays',
        'no-misleading-character-class',
        'no-useless-backreference',
        'unicorn/no-invalid-dom-token',
        'unicorn/no-prevent-default-in-passive-listener',
    ];
    const code = [
        "new RegExp('[');",
        "const text = 'Value ${value}';",
        'let offset = 1; offset = offset;',
        'let limit = readLimit(); while (limit > 0) { next(); }',
        'const ratio = item?.amount / count;',
        'for (let i = 0; i < rows.length; i--) { log(rows[i]); }',
        'let result: number | undefined; log(result);',
        'const externalId = 9007199254740993;',
        "log(['a', , 'c']);",
        'log(/[👍]/.test(name));',
        String.raw`log(/(a)|b\1/u.test(name));`,
        "element.classList.add('primary disabled');",
        "element.addEventListener('touchmove', event => { event.preventDefault(); }, { passive: true });",
    ].join('\n');
    for (const filename of ['src/app/probe.ts', 'projects/fd-ui-kit/src/lib/probe.spec.ts']) {
        const { rules, plugins } = await eslint.calculateConfigForFile(filename);
        const selected = {};
        for (const name of names) {
            assert.equal(rules[name]?.[0], 2, name);
            selected[name] = rules[name];
        }
        const config = { files: ['**/*.ts'], languageOptions: { parser }, plugins: { unicorn: plugins.unicorn }, rules: selected };
        assert.deepEqual(
            new Linter().verify(code, [config], { filename }).map(message => message.ruleId),
            names,
        );
    }
});

test('tooling, browser fixtures and root configs use the same checks as scripts', async () => {
    const eslint = new ESLint();
    const { rules } = await eslint.calculateConfigForFile('scripts/verify-template-lint.mjs');
    assert.equal(rules['no-useless-assignment'][0], 2);
    for (const path of [
        'eslint/tests/config/guardrails-lint.test.mjs',
        'quality/modern-web-guidance/browser.mjs',
        'e2e/support/openapi-fixtures.mjs',
        'vitest.config.mjs',
        '.dependency-cruiser.cjs',
    ]) {
        const actual = await eslint.calculateConfigForFile(path);
        for (const [name, setting] of Object.entries(rules)) {
            assert.deepEqual(actual.rules[name], setting, path + ' ' + name);
        }
    }
});

test('numeric pipes in app templates require a locale without restricting localized pipes or signals', async () => {
    const eslint = new ESLint();
    const rule = 'no-restricted-syntax';
    for (const filename of ['src/app/probe.html', 'projects/fooddiary-admin/src/app/probe.html']) {
        const { languageOptions, rules } = await eslint.calculateConfigForFile(filename);
        assert.equal(rules[rule]?.[0], 2, filename);
        const config = { files: ['**/*.html'], languageOptions, rules: { [rule]: rules[rule] } };
        const lintTemplate = html => new Linter().verify(html, [config], { filename }).map(message => message.ruleId);
        assert.deepEqual(
            lintTemplate("{{ count() | number }} {{ ratio | percent: digits }} {{ price | currency: code : 'symbol' : digits }}"),
            [rule, rule, rule],
        );
        assert.deepEqual(
            lintTemplate(`
                {{ count() | number: digits : locale() }} {{ ratio | percent: digits : language() }}
                {{ price | currency: code : 'symbol' : digits : locale() }} {{ total | localizedNumber: language() }}
            `),
            [],
        );
    }
    assert.equal((await eslint.calculateConfigForFile('projects/fd-ui-kit/src/lib/probe.html')).rules[rule], undefined);
});

test('checks runtime code across applications, packages and shared API without applying runtime rules to specs', async () => {
    const eslint = new ESLint();
    for (const path of [
        'src/app/probe.ts',
        'projects/fooddiary-admin/src/app/probe.ts',
        'projects/fd-ui-kit/src/lib/probe.ts',
        'projects/fd-api/probe.ts',
    ]) {
        const { rules } = await eslint.calculateConfigForFile(path);
        for (const name of [
            'local/no-untracked-clock-in-computed',
            'no-empty',
            'no-fallthrough',
            'no-promise-executor-return',
            'no-useless-return',
            '@typescript-eslint/no-unused-expressions',
            '@typescript-eslint/no-unnecessary-type-conversion',
            '@typescript-eslint/no-unused-private-class-members',
            '@typescript-eslint/no-unsafe-declaration-merging',
            '@angular-eslint/use-pipe-transform-interface',
            '@angular-eslint/directive-selector',
            '@angular-eslint/prefer-service-decorator',
            'unicorn/no-boolean-sort-comparator',
            'unicorn/no-impossible-length-comparison',
            'unicorn/no-invalid-intl-options',
            'unicorn/no-mismatched-map-key',
            'unicorn/no-late-event-control',
            'local/no-translated-signal-snapshot',
            'unicorn/no-late-current-target-access',
            'unicorn/no-unused-builtin-method-return',
            'unicorn/no-unsafe-promise-all-settled-values',
            'unicorn/no-duplicate-set-values',
            'unicorn/no-duplicate-loops',
            'rxjs-x/no-ignored-notifier',
            'rxjs-x/no-ignored-takewhile-value',
            'rxjs-x/no-redundant-notify',
            'rxjs-x/no-subject-unsubscribe',
            'rxjs-x/throw-error',
            'rxjs-x/no-sharereplay-before-takeuntil',
            'rxjs-x/no-unsafe-takeuntil',
        ]) {
            assert.equal(rules[name]?.[0], 2, `${name} in ${path}`);
        }
        assert.ok(rules['rxjs-x/no-unsafe-takeuntil'][1].alias.includes('takeUntilDestroyed'));
        assert.ok(rules['rxjs-x/no-sharereplay-before-takeuntil'][1].takeUntilAlias.includes('takeUntilDestroyed'));
    }
    const template = await eslint.calculateConfigForFile('src/app/probe.html');
    assert.equal(template.rules['@angular-eslint/template/no-nested-tags'][0], 2);
    const { rules } = await eslint.calculateConfigForFile('src/app/probe.spec.ts');
    assert.equal(rules[clockRule], undefined);
});

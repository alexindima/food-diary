import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ESLint } from 'eslint';

import { clientRoot } from '../../scopes.js';

test('only Angular signal references need readonly, including writable aliases', async () => {
    const eslint = new ESLint({ cwd: clientRoot });
    const code = [
        "import type { Signal as Read, WritableSignal } from '@angular/core';",
        'type Signal<T> = () => T;',
        'declare const source: { index: Read<number>; count: WritableSignal<number>; callback: Signal<number> };',
        'export class View {',
        '    protected index = source.index;',
        '    protected count = source.count;',
        '    protected callback = source.callback;',
        '    protected readonly total = source.count;',
        '    public reset(): void { this.total.set(0); this.total.update(value => value + 1); }',
        '}',
    ].join('\n');
    const [result] = await eslint.lintText(code, { filePath: 'src/app/shell/sidebar/sidebar.ts' });
    assert.deepEqual(
        result.messages.map(({ ruleId, line, column }) => [ruleId, line, column]),
        [
            ['local/readonly-signal-alias', 5, 15],
            ['local/readonly-signal-alias', 6, 15],
        ],
    );
});

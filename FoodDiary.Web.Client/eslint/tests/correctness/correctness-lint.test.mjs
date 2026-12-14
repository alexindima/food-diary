import assert from 'node:assert/strict';
import { test } from 'node:test';

import templateParser from '@angular-eslint/template-parser';
import parser from '@typescript-eslint/parser';
import { ESLint, Linter, RuleTester } from 'eslint';

import asyncFunctionSuffix from '../../rules/correctness/async-function-suffix.js';
import noComponentFileSuffix from '../../rules/correctness/no-component-file-suffix.js';
import noLocallyCaughtThrow from '../../rules/correctness/no-locally-caught-throw.js';
import noMojibake from '../../rules/correctness/no-mojibake.js';
import { clientRoot } from '../../scopes.js';

const tester = new RuleTester({ languageOptions: { parser } });

test('TypeScript rejects duplicate imports and lost causes but allows a separate type import', async () => {
    const eslint = new ESLint({ cwd: clientRoot });
    const config = await eslint.calculateConfigForFile('src/app/app.ts');
    const names = ['no-duplicate-imports', 'no-useless-catch', 'preserve-caught-error'];
    const linter = new Linter();
    const rules = Object.fromEntries(names.map(name => [name, config.rules[name]]));
    const lint = code => linter.verify(code, { languageOptions: { parser }, rules }).map(message => message.ruleId);
    assert.deepEqual(lint("import { map } from 'rxjs'; import { of } from 'rxjs';"), ['no-duplicate-imports']);
    assert.deepEqual(lint("import { map } from 'rxjs'; import type { Observable } from 'rxjs';"), []);
    assert.deepEqual(lint('try { load(); } catch (error) { throw error; }'), ['no-useless-catch']);
    assert.deepEqual(lint("try { load(); } catch (error) { throw new Error('Failed'); }"), ['preserve-caught-error']);
    assert.deepEqual(lint("try { load(); } catch (error) { throw new Error('Failed', { cause: error }); }"), []);
});

test('checks async method and field names while exempting router callbacks and guards', () => {
    tester.run('async-function-suffix', asyncFunctionSuffix, {
        valid: [
            'const route = { loadComponent: async () => Page, canMatch: async () => true };',
            'async function sessionGuard() {}',
            'class Editor { saveAsync = async () => true; reset() {} }',
        ],
        invalid: [
            {
                code: 'class Editor { async save() {} resetAsync = () => true; }',
                errors: [
                    { messageId: 'missingSuffix', data: { name: 'save' } },
                    { messageId: 'unexpectedSuffix', data: { name: 'resetAsync' } },
                ],
            },
        ],
    });
});

test('local throw detection resets depth for callbacks and restores it on exit', () => {
    tester.run('no-locally-caught-throw', noLocallyCaughtThrow, {
        valid: [
            'try { throw error; } finally { cleanup(); }',
            'try { schedule(() => { throw error; }); } catch {}',
            'try { read(); } catch (error) { throw error; }',
            "try { read(); } catch (error) { throw new Error('Read failed', { cause: error }); }",
            'try { read(); } catch { recover(); } finally { throw failure; }',
            'try { try { throw error; } finally { cleanup(); } } finally { cleanup(); }',
        ],
        invalid: [
            {
                code: 'try { try { read(); } catch (error) {\nthrow error; } } catch { recover(); }',
                errors: [{ messageId: 'locallyCaughtThrow', line: 2 }],
            },
            {
                code: 'try { schedule(() => { throw error; });\nthrow failure; } catch {}',
                errors: [{ messageId: 'locallyCaughtThrow', line: 2 }],
            },
        ],
    });
});

test('shared rules keep the same diagnostics for TypeScript and external templates', () => {
    const rules = { 'no-component-file-suffix': noComponentFileSuffix, 'no-mojibake': noMojibake };
    const marker = String.fromCodePoint(0xfffd);
    for (const [extension, language, code] of [
        ['spec.ts', parser, `const title = 'Молоко${marker}';`],
        ['html', templateParser, `<span>Молоко${marker}</span>`],
    ]) {
        const config = {
            files: ['**/*.{ts,html}'],
            languageOptions: { parser: language },
            plugins: { local: { rules } },
            rules: { 'local/no-component-file-suffix': 'error', 'local/no-mojibake': 'error' },
        };
        const linter = new Linter();
        const messages = linter.verify(code, [config], { filename: `editor.component.${extension}` });
        assert.deepEqual(
            messages.map(message => message.messageId),
            ['componentFileSuffix', 'mojibake'],
        );
        assert.equal(messages[1].column, code.indexOf(marker) + 1);
        assert.deepEqual(linter.verify(code.replace(marker, ''), [config], { filename: `editor.${extension}` }), []);
    }
});

import { test } from 'node:test';

import parser from '@typescript-eslint/parser';
import { RuleTester } from 'eslint';

import noNestedSubscribe from '../../rules/rxjs/no-nested-subscribe.js';

test('reports nested subscriptions and restores depth before the next independent subscription', () => {
    const tester = new RuleTester({ languageOptions: { parser } });
    const code = "outer.subscribe({ next: value => load(value)['subscribe'](render) }); other.subscribe(log);";
    tester.run('no-nested-subscribe', noNestedSubscribe, {
        valid: ['outer.pipe(switchMap(load)).subscribe(render); other.subscribe(log);'],
        invalid: [
            {
                code,
                errors: [{ messageId: 'nestedSubscribe', column: code.indexOf('load(') + 1 }],
            },
        ],
    });
});

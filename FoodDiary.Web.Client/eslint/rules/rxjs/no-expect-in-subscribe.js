/* eslint-disable @typescript-eslint/explicit-function-return-type -- This JavaScript rule uses the parser's inferred AST node shapes. */
import { bindingOf } from '../../utils/identifier-binding.js';

const subscribe = 'CallExpression[callee.property.name="subscribe"]';
const callback = ':matches(ArrowFunctionExpression, FunctionExpression)';
const selectors = [`${subscribe} > ${callback} CallExpression`, `${subscribe} > ObjectExpression > Property > ${callback} CallExpression`];

export default {
    meta: {
        type: 'problem',
        docs: { description: 'Keep Vitest assertions observable when a subscription emits nothing.' },
        schema: [],
        messages: {
            unobserved:
                'This assertion can be skipped if the callback never runs. Await firstValueFrom for one response or assert on a spy after the subscription.',
        },
    },
    create(context) {
        return {
            [selectors.join(', ')]({ callee }) {
                const identifier = callee.type === 'MemberExpression' && callee.property.name === 'soft' ? callee.object : callee;
                if (identifier.type !== 'Identifier') {
                    return;
                }
                const binding = bindingOf(context.sourceCode, identifier);
                const isExpect = binding
                    ? binding.parent?.source?.value === 'vitest' && binding.node.imported?.name === 'expect'
                    : identifier.name === 'expect';
                if (isExpect) {
                    context.report({ node: identifier, messageId: 'unobserved' });
                }
            },
        };
    },
};

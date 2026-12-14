/* eslint-disable @typescript-eslint/explicit-function-return-type -- Local JavaScript rules inspect the TypeScript parser's ESTree nodes. */
import { bindingOf } from '../../utils/identifier-binding.js';
import { singleExpression } from '../../utils/vitest-assertions.js';

function isPositiveDelay(source, node) {
    if (node?.type === 'Identifier') {
        const binding = bindingOf(source, node);
        return binding?.parent?.kind === 'const' && binding.node.init?.type === 'Literal' && binding.node.init.value > 0;
    }
    return node?.type === 'Literal' && node.value > 0;
}

function isTimeout(source, callee) {
    if (callee.type === 'Identifier') {
        return callee.name === 'setTimeout' && !bindingOf(source, callee);
    }
    return (
        callee.type === 'MemberExpression' &&
        callee.property.name === 'setTimeout' &&
        ['globalThis', 'window'].includes(callee.object.name) &&
        !bindingOf(source, callee.object)
    );
}

function callsResolver(callback, resolver) {
    if (callback?.type === 'Identifier') {
        return callback.name === resolver;
    }
    if (callback?.type !== 'ArrowFunctionExpression' || callback.params.length > 0) {
        return false;
    }
    const call = singleExpression(callback.body);
    return call?.type === 'CallExpression' && call.callee.name === resolver && call.arguments.length === 0;
}

// Restrict this to simple sleeps. Timer callbacks that do actual work and
// zero-delay yields to the next browser task have different semantics.
function sleepCall(executor) {
    if (!['ArrowFunctionExpression', 'FunctionExpression'].includes(executor?.type)) {
        return;
    }
    const { body, params } = executor;
    const call = singleExpression(body);
    if (
        call?.type === 'CallExpression' &&
        params[0]?.type === 'Identifier' &&
        call.arguments.length === 2 &&
        callsResolver(call.arguments[0], params[0].name)
    ) {
        return call;
    }
    return;
}

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            sleep: 'Wait for an observable result or advance fake timers instead of sleeping for a fixed delay.',
        },
    },
    create(context) {
        return {
            'NewExpression[callee.name="Promise"]'(node) {
                const call = sleepCall(node.arguments[0]);
                const source = context.sourceCode;
                if (
                    call &&
                    !bindingOf(source, node.callee) &&
                    isTimeout(source, call.callee) &&
                    isPositiveDelay(source, call.arguments[1])
                ) {
                    context.report({ node: call, messageId: 'sleep' });
                }
            },
        };
    },
};

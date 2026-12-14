/* eslint-disable @typescript-eslint/explicit-function-return-type -- Local JavaScript rules inspect the TypeScript parser's ESTree nodes. */
import { isNegatedMockCall, isVitestBinding, isVitestExpect, queryOf, singleExpression } from '../../utils/vitest-assertions.js';

function isPrematureWait(source, check) {
    if (check?.type !== 'CallExpression' || check.callee.type !== 'MemberExpression') {
        return false;
    }
    const { object, property } = check.callee;
    if (object.type === 'CallExpression' && isVitestExpect(source, object.callee)) {
        return property.name === 'toHaveBeenCalledTimes' && check.arguments[0]?.value === 0;
    }
    return isNegatedMockCall(source, check);
}

function isRepeatedAction(source, node) {
    const { object, property } = node.callee;
    if (property.name === 'click') {
        return node.arguments.length === 0;
    }
    // TestRequest.flush delivers a response. A scheduler's flush is synchronization.
    return queryOf(source, object)?.callee?.property?.name === 'expectOne';
}

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            action: 'A waitFor callback may run repeatedly. Return the button or test request, then click or flush it once outside waitFor.',
            premature:
                'A negative mock check may pass on the first poll. Await the operation or its completion signal before checking the mock.',
        },
    },
    create(context) {
        const source = context.sourceCode;
        const callbacks = new WeakSet();
        return {
            'CallExpression[callee.property.name="waitFor"]'(node) {
                const callback = node.arguments[0];
                if (
                    !isVitestBinding(source, node.callee.object, ['vi', 'vitest']) ||
                    !['ArrowFunctionExpression', 'FunctionExpression'].includes(callback?.type)
                ) {
                    return;
                }
                callbacks.add(callback);
                const check = singleExpression(callback.body);
                if (isPrematureWait(source, check)) {
                    context.report({ node: check, messageId: 'premature' });
                }
            },
            'CallExpression[callee.property.name=/^(click|flush)$/]'(node) {
                const owner = source
                    .getAncestors(node)
                    .findLast(parent => ['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'].includes(parent.type));
                if (callbacks.has(owner) && isRepeatedAction(source, node)) {
                    context.report({ node, messageId: 'action' });
                }
            },
        };
    },
};

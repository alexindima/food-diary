/* eslint-disable @typescript-eslint/explicit-function-return-type -- Local JavaScript rules inspect the TypeScript parser's ESTree nodes. */
import { bindingOf } from '../../utils/identifier-binding.js';
import { isVitestBinding, isVitestExpect, queryOf } from '../../utils/vitest-assertions.js';

function isTestCall(source, node) {
    if (node.type !== 'CallExpression') {
        return false;
    }
    const { callee } = node;
    const each = callee.type === 'CallExpression' && callee.callee.property?.name === 'each';
    return isVitestBinding(source, each ? callee.callee.object : callee, ['it', 'test']);
}

function testBody(source, node) {
    const test = source.getAncestors(node).findLast(parent => isTestCall(source, parent));
    return test?.arguments.find(argument => ['ArrowFunctionExpression', 'FunctionExpression'].includes(argument.type))?.body;
}

function isDynamicList(source, list) {
    const value = queryOf(source, list);
    // Explicit vectors and records of fixed totals are outside this check.
    return value?.type !== 'ArrayExpression' && value?.callee?.object?.name !== 'Object';
}

function everyList(node) {
    const matcher = node.parent.parent;
    if (node.parent.property?.name !== 'toBe' || matcher.arguments?.[0]?.value !== true) {
        return;
    }
    const call = node.arguments[0]?.callee;
    return call?.property?.name === 'every' ? call.object : undefined;
}

function isDomCollection(node) {
    return node?.type === 'CallExpression' && node.callee.property?.name === 'querySelectorAll';
}

// A fresh query inside every() cannot have a prior size check on that snapshot.
// Named collections may already be covered by a length or content assertion.
function isInlineDomList(source, list) {
    if (list.type === 'ArrayExpression') {
        const [item] = list.elements;
        return list.elements.length === 1 && item?.type === 'SpreadElement' && isDomCollection(item.argument);
    }
    if (list.type !== 'CallExpression' || !isDomCollection(list.arguments[0])) {
        return false;
    }
    const { callee } = list;
    return callee.object?.name === 'Array' && callee.property.name === 'from' && !bindingOf(source, callee.object);
}

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            empty: 'Every predicate succeeds for an empty collection. Check the expected length or compare the complete array.',
        },
    },
    create(context) {
        const source = context.sourceCode;
        const tests = new Map();
        return {
            CallExpression(node) {
                if (!isVitestExpect(source, node.callee)) {
                    return;
                }
                const list = everyList(node);
                if (list && isInlineDomList(source, list)) {
                    context.report({ node, messageId: 'empty' });
                    return;
                }
                const body = testBody(source, node);
                if (!body) {
                    return;
                }
                const checks = tests.get(body) ?? [];
                checks.push({ node, list });
                tests.set(body, checks);
            },
            'Program:exit'() {
                for (const checks of tests.values()) {
                    if (checks.every(({ list }) => list && isDynamicList(source, list))) {
                        context.report({ node: checks[0].node, messageId: 'empty' });
                    }
                }
            },
        };
    },
};

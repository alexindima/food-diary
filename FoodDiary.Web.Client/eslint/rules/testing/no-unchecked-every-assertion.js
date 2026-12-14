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

function helperReturn(body) {
    if (body?.type !== 'BlockStatement') {
        return body;
    }
    const [statement] = body.body;
    return body.body.length === 1 && statement.type === 'ReturnStatement' ? statement.argument : undefined;
}

function isDomHelper(source, value) {
    if (value?.type !== 'CallExpression' || value.callee.type !== 'Identifier') {
        return false;
    }
    const declaration = bindingOf(source, value.callee)?.node;
    const helper = declaration?.type === 'FunctionDeclaration' ? declaration : queryOf(source, value.callee);
    const result = helperReturn(helper?.body);
    return result && isInlineDomList(source, result);
}

function mockOwner(list) {
    return list?.property?.name === 'calls' && list.object.property?.name === 'mock' ? list.object.object : undefined;
}

const mockMatchers = new Set([
    'toHaveBeenCalled',
    'toHaveBeenCalledOnce',
    'toHaveBeenCalledWith',
    'toHaveBeenLastCalledWith',
    'toHaveBeenNthCalledWith',
    'toHaveBeenCalledExactlyOnceWith',
]);

function positiveSize({ matcher, expected, negated }) {
    if (!expected) {
        return false;
    }
    if (matcher === 'toBeGreaterThan') {
        return !negated && expected.value >= 0;
    }
    if (matcher === 'toBeGreaterThanOrEqual') {
        return !negated && expected.value > 0;
    }
    return (
        ['toBe', 'toEqual', 'toHaveLength', 'toHaveBeenCalledTimes'].includes(matcher) &&
        (negated ? expected.value === 0 : expected.value !== 0)
    );
}

function provesContent(assertion) {
    const { matcher, expected, negated } = assertion;
    if (matcher === 'toHaveLength') {
        return positiveSize(assertion);
    }
    return (
        !negated &&
        ['toEqual', 'toStrictEqual'].includes(matcher) &&
        expected?.type === 'ArrayExpression' &&
        expected.elements.some(element => element?.type !== 'SpreadElement')
    );
}

function expectedArgument(source, argument) {
    const value = queryOf(source, argument);
    return typeof value?.value === 'number' ? value : argument;
}

function assertionOf(source, call) {
    const chain = call?.callee?.object;
    const negated = chain?.property?.name === 'not';
    const expectation = negated ? chain.object : chain;
    if (expectation?.type !== 'CallExpression' || !isVitestExpect(source, expectation.callee) || !expectation.arguments[0]) {
        return;
    }
    const expected = expectedArgument(source, call.arguments[0]);
    return { subject: expectation.arguments[0], matcher: call.callee.property.name, expected, negated };
}

function checkedMock(assertion) {
    if (assertion.matcher === 'toHaveBeenCalledTimes') {
        return positiveSize(assertion);
    }
    return !assertion.negated && mockMatchers.has(assertion.matcher);
}

// A mock exposes one call list. Repeating a DOM query creates a different snapshot.
function collectionKey(source, list) {
    const origin = queryOf(source, list);
    return source.getText(mockOwner(origin) ? origin : list);
}

function checksList(source, assertion, target) {
    if (!assertion) {
        return false;
    }
    const { subject } = assertion;
    if (source.getText(subject) === target.mock) {
        return checkedMock(assertion);
    }
    if (subject.property?.name === 'length') {
        return collectionKey(source, subject.object) === target.list && positiveSize(assertion);
    }
    const list = ['filter', 'map'].includes(subject.callee?.property?.name) ? subject.callee.object : subject;
    return collectionKey(source, list) === target.list && provesContent(assertion);
}

function clearsCalls(source, statement, mock) {
    const callee = statement.expression?.callee;
    const method = callee?.property?.name;
    if (['mockClear', 'mockReset', 'mockRestore'].includes(method)) {
        return source.getText(callee.object) === mock;
    }
    return (
        ['clearAllMocks', 'resetAllMocks', 'restoreAllMocks'].includes(method) && isVitestBinding(source, callee.object, ['vi', 'vitest'])
    );
}

function uncheckedCollection(source, node, list) {
    const origin = queryOf(source, list);
    const owner = mockOwner(origin);
    if (!owner && !isDomHelper(source, origin)) {
        return false;
    }
    return uncheckedInBlock(source, node.parent.parent.parent, list, owner);
}

// Only an earlier assertion in the same block can establish that this collection exists.
function uncheckedInBlock(source, statement, list, owner) {
    const statements = statement.parent?.body;
    if (!Array.isArray(statements)) {
        return false;
    }
    const target = { list: collectionKey(source, list), mock: owner && source.getText(owner) };
    const before = statements.slice(0, statements.indexOf(statement));
    const reset = owner ? before.findLastIndex(previous => clearsCalls(source, previous, target.mock)) : -1;
    return !before.slice(reset + 1).some(previous => checksList(source, assertionOf(source, previous.expression), target));
}

function assertedInLoop(source, loop, reference) {
    // A reference in expect(value, message) only counts when it is part of the value.
    if (!source.getAncestors(reference.identifier).includes(loop.body)) {
        return false;
    }
    for (let node = reference.identifier; node !== loop.body; node = node.parent) {
        const call = node.parent;
        if (call.type === 'CallExpression' && call.arguments[0] === node && isVitestExpect(source, call.callee)) {
            return true;
        }
    }
    return false;
}

function guardedBeforeLoop(source, loop, list) {
    // A const DOM snapshot can be checked before a branch containing the loop.
    // Stop at its declaration block so a shadowed variable cannot provide the guard.
    const declarationBlock = bindingOf(source, list).parent.parent;
    for (let node = loop; node && node !== declarationBlock; node = node.parent) {
        if (Array.isArray(node.parent?.body) && !uncheckedInBlock(source, node, list)) {
            return true;
        }
    }
    return false;
}

function uncheckedDomLoop(source, loop) {
    const list = loop.right;
    if (!isDomCollection(queryOf(source, list))) {
        return false;
    }
    if (list.type === 'Identifier' && guardedBeforeLoop(source, loop, list)) {
        return false;
    }
    return source.getDeclaredVariables(loop.left).some(variable => variable.references.some(ref => assertedInLoop(source, loop, ref)));
}

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            empty: 'Every predicate succeeds for an empty collection. Check the expected length or compare the complete array.',
            emptyLoop:
                'An empty DOM query skips all assertions in this loop. Capture the collection and assert its length before iterating.',
        },
    },
    create(context) {
        const source = context.sourceCode;
        const tests = new Map();
        return {
            ForOfStatement(node) {
                if (uncheckedDomLoop(source, node)) {
                    context.report({ node, messageId: 'emptyLoop' });
                }
            },
            CallExpression(node) {
                if (!isVitestExpect(source, node.callee)) {
                    return;
                }
                const list = everyList(node);
                if (list && (isInlineDomList(source, list) || uncheckedCollection(source, node, list))) {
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

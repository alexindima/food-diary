/* eslint-disable @typescript-eslint/explicit-function-return-type -- Local JavaScript rules inspect the TypeScript parser's ESTree nodes. */
import { bindingOf } from './identifier-binding.js';

const domQueries = new Set(['querySelector', 'closest', 'getElementById']);

function isDomQuery(call) {
    return call?.type === 'CallExpression' && call.callee.type === 'MemberExpression' && domQueries.has(call.callee.property.name);
}

function isVitestBinding(source, identifier, names) {
    if (identifier.type !== 'Identifier') {
        return false;
    }
    const binding = bindingOf(source, identifier);
    return binding
        ? binding.parent?.source?.value === 'vitest' && names.includes(binding.node.imported?.name)
        : names.includes(identifier.name);
}

function isVitestExpect(source, callee) {
    const identifier = callee.type === 'MemberExpression' && callee.property.name === 'soft' ? callee.object : callee;
    return isVitestBinding(source, identifier, ['expect']);
}

function queryOf(source, value) {
    if (value?.type !== 'Identifier') {
        return value;
    }
    const binding = bindingOf(source, value);
    return binding?.parent?.kind === 'const' && binding.node.id.type === 'Identifier' ? binding.node.init : undefined;
}

function testsOnlyNull(source, node) {
    if (node?.type !== 'BinaryExpression' || !['!==', '==='].includes(node.operator)) {
        return false;
    }
    return (
        (node.left.value === null && isOptionalDomQuery(queryOf(source, node.right))) ||
        (node.right.value === null && isOptionalDomQuery(queryOf(source, node.left)))
    );
}

function negatesNull(expect) {
    return expect.parent.property?.name === 'not' && expect.parent.parent.property?.name === 'toBeNull';
}

function testsOnlyUndefined(expect) {
    const matcher = expect.parent.property?.name;
    return matcher === 'toBeDefined' || (matcher === 'not' && expect.parent.parent.property?.name === 'toBeUndefined');
}

function isOptionalDomQuery(node) {
    return node?.type === 'ChainExpression' && isDomQuery(node.expression);
}

export const noNullableDomAssertion = {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            nullable:
                'A DOM query can return null or be skipped by optional chaining. Assert the element type or account for both null and undefined.',
        },
    },
    create(context) {
        const source = context.sourceCode;
        return {
            CallExpression(node) {
                if (!isVitestExpect(source, node.callee)) {
                    return;
                }
                const [value] = node.arguments;
                const query = queryOf(source, value);
                const optional = isOptionalDomQuery(query);
                if (
                    (optional && negatesNull(node)) ||
                    ((optional || isDomQuery(query)) && testsOnlyUndefined(node)) ||
                    testsOnlyNull(source, value)
                ) {
                    context.report({ node: value, messageId: 'nullable' });
                }
            },
        };
    },
};

function isFixtureUpdate(statement) {
    const expression = statement?.expression;
    const awaited = expression?.type === 'AwaitExpression';
    const call = awaited ? expression.argument : expression;
    return (
        call?.type === 'CallExpression' &&
        call.arguments.length === 0 &&
        call.callee.type === 'MemberExpression' &&
        call.callee.property.name === (awaited ? 'whenStable' : 'detectChanges')
    );
}

function nextExpressionAfterFixtureUpdates(statement) {
    const body = statement.parent.body;
    if (!Array.isArray(body)) {
        return;
    }
    let index = body.indexOf(statement) + 1;
    while (isFixtureUpdate(body[index])) {
        index++;
    }
    return body[index]?.expression;
}

function isNegatedMockCall(source, expression) {
    const matcher = expression?.callee;
    if (!['toHaveBeenCalled', 'toHaveBeenCalledWith'].includes(matcher?.property?.name)) {
        return false;
    }
    const expectation = matcher.object.object;
    return matcher.object.property?.name === 'not' && expectation.type === 'CallExpression' && isVitestExpect(source, expectation.callee);
}

export const noOptionalDomActionBeforeNegativeAssertion = {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            skipped:
                'A missing element skips this action and can make the following negative assertion pass. Require the element before acting.',
        },
    },
    create(context) {
        return {
            'ExpressionStatement > ChainExpression'(node) {
                const action = node.expression.callee;
                if (!action?.optional || !['click', 'dispatchEvent', 'requestSubmit'].includes(action.property?.name)) {
                    return;
                }
                const formSubmit = action.property.name === 'requestSubmit' && action.object.property?.name === 'form';
                if (
                    (formSubmit || isDomQuery(action.object)) &&
                    isNegatedMockCall(context.sourceCode, nextExpressionAfterFixtureUpdates(node.parent))
                ) {
                    context.report({ node, messageId: 'skipped' });
                }
            },
        };
    },
};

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

export const noUncheckedEveryAssertion = {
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

function singleExpression(body) {
    return body.type === 'BlockStatement' && body.body.length === 1 ? body.body[0].expression : body;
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

export const noUnsafeWaitFor = {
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

export const noFixedTestDelay = {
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

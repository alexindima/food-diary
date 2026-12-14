/* eslint-disable @typescript-eslint/explicit-function-return-type -- Local JavaScript rules inspect the TypeScript parser's ESTree nodes. */
import { bindingOf } from './identifier-binding.js';

const domQueries = new Set(['querySelector', 'closest', 'getElementById']);

export function isDomQuery(call) {
    return call?.type === 'CallExpression' && call.callee.type === 'MemberExpression' && domQueries.has(call.callee.property.name);
}

export function isVitestBinding(source, identifier, names) {
    if (identifier.type !== 'Identifier') {
        return false;
    }
    const binding = bindingOf(source, identifier);
    return binding
        ? binding.parent?.source?.value === 'vitest' && names.includes(binding.node.imported?.name)
        : names.includes(identifier.name);
}

export function isVitestExpect(source, callee) {
    const identifier = callee.type === 'MemberExpression' && callee.property.name === 'soft' ? callee.object : callee;
    return isVitestBinding(source, identifier, ['expect']);
}

export function queryOf(source, value) {
    if (value?.type !== 'Identifier') {
        return value;
    }
    const binding = bindingOf(source, value);
    return binding?.parent?.kind === 'const' && binding.node.id.type === 'Identifier' ? binding.node.init : undefined;
}

export function isNegatedMockCall(source, expression) {
    const matcher = expression?.callee;
    if (!['toHaveBeenCalled', 'toHaveBeenCalledWith'].includes(matcher?.property?.name)) {
        return false;
    }
    const expectation = matcher.object.object;
    return matcher.object.property?.name === 'not' && expectation.type === 'CallExpression' && isVitestExpect(source, expectation.callee);
}

export function singleExpression(body) {
    return body.type === 'BlockStatement' && body.body.length === 1 ? body.body[0].expression : body;
}

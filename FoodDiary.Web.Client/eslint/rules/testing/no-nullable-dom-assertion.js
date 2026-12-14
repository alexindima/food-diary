/* eslint-disable @typescript-eslint/explicit-function-return-type -- Local JavaScript rules inspect the TypeScript parser's ESTree nodes. */
import { isDomQuery, isVitestExpect, queryOf } from '../../utils/vitest-assertions.js';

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

export default {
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

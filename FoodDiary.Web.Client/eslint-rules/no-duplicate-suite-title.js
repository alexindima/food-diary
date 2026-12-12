/* eslint-disable @typescript-eslint/explicit-function-return-type -- This JavaScript rule uses the parser's inferred AST node shapes. */
function bindingOf(sourceCode, identifier) {
    for (let scope = sourceCode.getScope(identifier); scope; scope = scope.upper) {
        const variable = scope.set.get(identifier.name);
        if (variable) {
            return variable.defs[0];
        }
    }
    return;
}

function isVitestSuite(sourceCode, callee) {
    const binding = bindingOf(sourceCode, callee);
    if (!binding) {
        return callee.name === 'describe' || callee.name === 'suite';
    }
    return binding.parent?.source?.value === 'vitest' && ['describe', 'suite'].includes(binding.node.imported?.name);
}

function isPlaywrightSuite(sourceCode, callee) {
    if (
        callee.type !== 'MemberExpression' ||
        callee.object.type !== 'Identifier' ||
        callee.property.name !== 'describe' ||
        callee.computed
    ) {
        return false;
    }
    const binding = bindingOf(sourceCode, callee.object);
    return binding?.parent?.source?.value === '@playwright/test' && binding.node.imported?.name === 'test';
}

function isSuite(sourceCode, callee) {
    return callee.type === 'Identifier' ? isVitestSuite(sourceCode, callee) : isPlaywrightSuite(sourceCode, callee);
}

export default {
    meta: {
        type: 'problem',
        docs: { description: 'Keep sibling Vitest and Playwright suites distinguishable by title.' },
        schema: [],
        messages: { duplicate: 'A suite with this title already exists on line {{line}}. Give each sibling suite a distinct title.' },
    },
    create(context) {
        const suites = new WeakMap();
        return {
            'ExpressionStatement > CallExpression'(node) {
                const [title] = node.arguments;
                const text =
                    title?.type === 'TemplateLiteral' && title.expressions.length === 0 ? title.quasis[0].value.cooked : title?.value;
                if (typeof text !== 'string' || !isSuite(context.sourceCode, node.callee)) {
                    return;
                }
                const parent = node.parent.parent;
                const titles = suites.get(parent) ?? new Map();
                const line = titles.get(text);
                if (line !== undefined) {
                    context.report({ node: title, messageId: 'duplicate', data: { line } });
                    return;
                }
                titles.set(text, title.loc.start.line);
                suites.set(parent, titles);
            },
        };
    },
};

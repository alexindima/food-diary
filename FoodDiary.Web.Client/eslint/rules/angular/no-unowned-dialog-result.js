/* eslint-disable @typescript-eslint/explicit-function-return-type -- Local JavaScript rules inspect the TypeScript parser's AST. */
import { angularDecorator } from '../../utils/angular-source.js';

function hasResultHandler(observer) {
    if (observer?.type === 'ObjectExpression') {
        return observer.properties.some(property => property.type === 'Property' && property.key.name === 'next');
    }
    return observer?.type === 'ArrowFunctionExpression' || observer?.type === 'FunctionExpression';
}

function inComponentMethod(source, node) {
    const member = source
        .getAncestors(node)
        .findLast(ancestor => ancestor.type === 'MethodDefinition' || ancestor.type === 'PropertyDefinition');
    if (member?.type !== 'MethodDefinition' || member.static) {
        return false;
    }
    const owner = member.parent.parent;
    return owner.type === 'ClassDeclaration' && angularDecorator(source.parserServices.esTreeNodeToTSNodeMap.get(owner), 'Component');
}

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            unowned:
                'A dialog can outlive its component. Use takeUntilDestroyed(this.destroyRef) or a helper that owns the result subscription.',
        },
    },
    create(context) {
        return {
            // Only direct calls with a discarded subscription. A retained subscription
            // or an operator chain may already bind cleanup to the owner.
            'ExpressionStatement > CallExpression[callee.property.name="subscribe"][callee.object.callee.property.name="afterClosed"]'(
                node,
            ) {
                if (hasResultHandler(node.arguments[0]) && inComponentMethod(context.sourceCode, node)) {
                    context.report({ node: node.callee.property, messageId: 'unowned' });
                }
            },
        };
    },
};

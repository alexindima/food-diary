import { angularDecorator, hasProvidedInFallback } from '../../utils/angular-source.js';
import { importedName } from '../../utils/identifier-binding.js';

function hasResultHandler(observer) {
    if (observer?.type === 'ObjectExpression') {
        return observer.properties.some(property => property.type === 'Property' && property.key.name === 'next');
    }
    return observer?.type === 'ArrowFunctionExpression' || observer?.type === 'FunctionExpression';
}

function inOwnerMethod(source, node, includeFacade) {
    const member = source
        .getAncestors(node)
        .findLast(ancestor => ancestor.type === 'MethodDefinition' || ancestor.type === 'PropertyDefinition');
    if (member?.type !== 'MethodDefinition' || member.static) {
        return false;
    }
    const owner = member.parent.parent;
    if (owner.type !== 'ClassDeclaration') {
        return false;
    }
    const declaration = source.parserServices.esTreeNodeToTSNodeMap.get(owner);
    if (angularDecorator(declaration, 'Component')) {
        return true;
    }
    const injectable = includeFacade && owner.id?.name.endsWith('Facade') && angularDecorator(declaration, 'Injectable');
    return injectable && !hasProvidedInFallback(injectable);
}

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            unownedPromise: 'Bind the dialog result to its owner before firstValueFrom and provide a default value for cancellation.',
            unowned:
                'A dialog can outlive its component. Use takeUntilDestroyed(this.destroyRef) or a helper that owns the result subscription.',
        },
    },
    create(context) {
        return {
            // Retained references may already have an explicit close callback on the owner.
            'CallExpression[arguments.0.callee.property.name="afterClosed"][arguments.0.callee.object.callee.property.name="open"]'(node) {
                const source = context.sourceCode;
                if (importedName(source, node.callee, 'rxjs') === 'firstValueFrom' && inOwnerMethod(source, node, true)) {
                    context.report({ node: node.callee, messageId: 'unownedPromise' });
                }
            },
            // Only direct calls with a discarded subscription. A retained subscription
            // or an operator chain may already bind cleanup to the owner.
            'ExpressionStatement > CallExpression[callee.property.name="subscribe"][callee.object.callee.property.name="afterClosed"]'(
                node,
            ) {
                if (hasResultHandler(node.arguments[0]) && inOwnerMethod(context.sourceCode, node, false)) {
                    context.report({ node: node.callee.property, messageId: 'unowned' });
                }
            },
        };
    },
};

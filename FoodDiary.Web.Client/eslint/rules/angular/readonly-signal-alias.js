import ts from 'typescript';

// Angular's Signal and its writable variants share a computed brand. A local
// type called Signal or an ordinary function with the same signature lacks it.
function isSignalBrand(declaration) {
    const name = declaration.name;
    return (
        name &&
        ts.isComputedPropertyName(name) &&
        ts.isIdentifier(name.expression) &&
        name.expression.text === 'SIGNAL' &&
        /[/\\]@angular[/\\]core[/\\]/u.test(declaration.getSourceFile().fileName)
    );
}

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: { readonly: 'Mark this Angular signal reference readonly. Use set() or update() to change a writable signal.' },
    },
    create(context) {
        const services = context.sourceCode.parserServices;
        return {
            // @angular-eslint/prefer-signals already checks the creation calls.
            PropertyDefinition(node) {
                if (node.readonly || !['Identifier', 'MemberExpression'].includes(node.value?.type)) {
                    return;
                }
                const type = services.getTypeAtLocation(node.value);
                if (type.getCallSignatures().length > 0 && type.getProperties().some(symbol => symbol.declarations?.some(isSignalBrand))) {
                    context.report({ node: node.key, messageId: 'readonly' });
                }
            },
        };
    },
};

/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
import { getPropertyName } from '../../utils/property-name.js';

const isInjectableCallExpression = node =>
    node?.type === 'CallExpression' &&
    node.callee.type === 'Identifier' &&
    node.callee.name === 'Injectable' &&
    node.arguments.length === 1;

const getSingleObjectProperty = node => {
    if (node?.type !== 'ObjectExpression' || node.properties.length !== 1) {
        return null;
    }

    return node.properties[0];
};

const isRootProvidedInProperty = property => {
    if (property?.type !== 'Property' || property.computed || getPropertyName(property.key) !== 'providedIn') {
        return false;
    }

    return property.value.type === 'Literal' && property.value.value === 'root';
};

const isRootProvidedInjectableDecorator = node => {
    if (!isInjectableCallExpression(node.expression)) {
        return false;
    }

    const [metadata] = node.expression.arguments;
    return isRootProvidedInProperty(getSingleObjectProperty(metadata));
};

export default {
    meta: {
        type: 'suggestion',
        docs: {
            description: "Prefer @Service() over @Injectable({ providedIn: 'root' }) for root singleton services.",
        },
        messages: {
            preferService:
                "Use @Service() instead of @Injectable({ providedIn: 'root' }) for root singleton services. Keep @Injectable for constructor DI, advanced providers, and non-root scopes.",
        },
        schema: [],
    },
    create(context) {
        return {
            Decorator(node) {
                if (!isRootProvidedInjectableDecorator(node)) {
                    return;
                }

                context.report({
                    node,
                    messageId: 'preferService',
                });
            },
        };
    },
};

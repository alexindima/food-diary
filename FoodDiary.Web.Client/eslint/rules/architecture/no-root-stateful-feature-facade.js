/* eslint-disable @typescript-eslint/explicit-function-return-type -- Local JavaScript rules use the TypeScript parser supplied by ESLint. */
import { classDeclaration, filePath } from '../../utils/angular-rule-context.js';
import { angularDecorator, hasProvidedInFallback, isStatefulFeatureFacade } from '../../utils/angular-source.js';

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            rootStatefulFacade:
                'Stateful feature facades must use @Injectable() and an explicit route/page/dialog/component provider without a root fallback.',
        },
    },
    create(context) {
        const path = filePath(context);
        return {
            ClassDeclaration(node) {
                const declaration = classDeclaration(context, node);
                if (!isStatefulFeatureFacade(path, declaration)) {
                    return;
                }
                const injectable = angularDecorator(declaration, 'Injectable');
                if (!injectable || angularDecorator(declaration, 'Service') || hasProvidedInFallback(injectable)) {
                    context.report({ node, messageId: 'rootStatefulFacade' });
                }
            },
        };
    },
};

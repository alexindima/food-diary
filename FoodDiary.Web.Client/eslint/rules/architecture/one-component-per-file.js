/* eslint-disable @typescript-eslint/explicit-function-return-type -- Local JavaScript rules use the TypeScript parser supplied by ESLint. */
import { classDeclaration } from '../../utils/angular-rule-context.js';
import { angularDecorator } from '../../utils/angular-source.js';

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: { extraComponent: 'Move this Angular component to its own TypeScript file beside its template.' },
    },
    create(context) {
        let seenComponent = false;
        return {
            ClassDeclaration(node) {
                if (!angularDecorator(classDeclaration(context, node), 'Component')) {
                    return;
                }
                if (seenComponent) {
                    context.report({ node, messageId: 'extraComponent' });
                }
                seenComponent = true;
            },
        };
    },
};

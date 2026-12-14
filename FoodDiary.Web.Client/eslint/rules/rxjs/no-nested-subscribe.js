/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
import { getPropertyName } from '../../utils/property-name.js';

const isSubscribeCall = node =>
    node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && getPropertyName(node.callee.property) === 'subscribe';

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Disallow subscribe() calls inside another subscribe() callback.',
        },
        messages: {
            nestedSubscribe: 'Avoid nested subscribe(). Compose observables with switchMap, concatMap, mergeMap, or exhaustMap.',
        },
        schema: [],
    },
    create(context) {
        let subscribeDepth = 0;

        return {
            CallExpression(node) {
                if (!isSubscribeCall(node)) {
                    return;
                }

                if (subscribeDepth > 0) {
                    context.report({
                        node,
                        messageId: 'nestedSubscribe',
                    });
                }

                subscribeDepth += 1;
            },
            'CallExpression:exit'(node) {
                if (isSubscribeCall(node)) {
                    subscribeDepth -= 1;
                }
            },
        };
    },
};

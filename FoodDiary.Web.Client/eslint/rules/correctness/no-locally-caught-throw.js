/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
const createNoLocallyCaughtThrowRule = context => {
    let caughtTryDepth = 0;
    const functionTryDepthStack = [];

    const enterFunction = () => {
        functionTryDepthStack.push(caughtTryDepth);
        caughtTryDepth = 0;
    };

    const exitFunction = () => {
        caughtTryDepth = functionTryDepthStack.pop() ?? 0;
    };

    return {
        FunctionDeclaration: enterFunction,
        'FunctionDeclaration:exit': exitFunction,
        FunctionExpression: enterFunction,
        'FunctionExpression:exit': exitFunction,
        ArrowFunctionExpression: enterFunction,
        'ArrowFunctionExpression:exit': exitFunction,
        TryStatement(node) {
            if (node.handler) {
                caughtTryDepth += 1;
            }
        },
        'TryStatement:exit'(node) {
            if (node.handler) {
                caughtTryDepth -= 1;
            }
        },
        ThrowStatement(node) {
            if (caughtTryDepth === 0) {
                return;
            }

            context.report({
                node,
                messageId: 'locallyCaughtThrow',
            });
        },
    };
};

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Disallow throwing exceptions inside try blocks that have a local catch handler.',
        },
        messages: {
            locallyCaughtThrow: 'Do not throw only to catch locally. Use an explicit control-flow branch instead.',
        },
        schema: [],
    },
    create: createNoLocallyCaughtThrowRule,
};

/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
const genericEventHandlerNamePattern = /^(?:handle[A-Z]\w*|onClick)$/;

const isGenericEventHandlerName = name => typeof name === 'string' && genericEventHandlerNamePattern.test(name);

const getTemplateCallName = node => {
    if (node?.type !== 'Call' || node.receiver?.type !== 'PropertyRead') {
        return null;
    }

    return node.receiver.receiver?.type === 'ImplicitReceiver' ? node.receiver.name : null;
};

const visitTemplateExpression = (node, visitor) => {
    if (!node || typeof node !== 'object') {
        return;
    }

    visitor(node);

    for (const childKey of ['ast', 'expressions', 'receiver', 'args', 'condition', 'trueExp', 'falseExp', 'left', 'right', 'exp']) {
        const child = node[childKey];

        if (Array.isArray(child)) {
            for (const item of child) {
                visitTemplateExpression(item, visitor);
            }
            continue;
        }

        visitTemplateExpression(child, visitor);
    }
};

const createActionOrientedTemplateEventHandlersRule = context => ({
    BoundEvent(node) {
        visitTemplateExpression(node.handler, expression => {
            const handlerName = getTemplateCallName(expression);

            if (!isGenericEventHandlerName(handlerName)) {
                return;
            }

            context.report({
                node: expression,
                messageId: 'genericEventHandler',
                data: {
                    name: handlerName,
                },
            });
        });
    },
});

export default {
    meta: {
        type: 'suggestion',
        docs: {
            description: 'Require Angular template event handlers to be named after the user action.',
        },
        messages: {
            genericEventHandler:
                'Rename `{{name}}` to the user action or outcome, for example `openCard()` instead of `handleClick()` or `handleOpen()`.',
        },
        schema: [],
    },
    create: createActionOrientedTemplateEventHandlersRule,
};

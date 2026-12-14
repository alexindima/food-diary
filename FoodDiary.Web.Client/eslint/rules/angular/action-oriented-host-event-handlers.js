/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
import { getPropertyName } from '../../utils/property-name.js';

const hostEventPropertyNamePattern = /^\(.+\)$/;
const genericHostEventHandlerPattern = /\b(?:handle[A-Z]\w*|onClick)\s*\(/;

const createActionOrientedHostEventHandlersRule = context => ({
    Property(node) {
        if (node.computed || !hostEventPropertyNamePattern.test(getPropertyName(node.key) ?? '')) {
            return;
        }

        if (node.value.type !== 'Literal' || typeof node.value.value !== 'string') {
            return;
        }

        const [handlerName] = node.value.value.match(/\b(?:handle[A-Z]\w*|onClick)\b/) ?? [];

        if (!handlerName || !genericHostEventHandlerPattern.test(node.value.value)) {
            return;
        }

        context.report({
            node: node.value,
            messageId: 'genericHostEventHandler',
            data: {
                name: handlerName,
            },
        });
    },
});

export default {
    meta: {
        type: 'suggestion',
        docs: {
            description: 'Require Angular host event handlers to be named after the user action.',
        },
        messages: {
            genericHostEventHandler:
                'Rename `{{name}}` to the user action or outcome, for example `openMenu()` instead of `handleClick()` or `onClick()`.',
        },
        schema: [],
    },
    create: createActionOrientedHostEventHandlersRule,
};

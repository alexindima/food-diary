import { hasTemplateAttribute } from '../../utils/template-attributes.js';

const createFormRequiresFormRootRule = context => ({
    Element(node) {
        if (node.name !== 'form' || hasTemplateAttribute(node, 'formRoot')) {
            return;
        }

        context.report({
            node,
            messageId: 'missingFormRoot',
        });
    },
});

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Require Angular templates to bind native forms through Signal Forms FormRoot.',
        },
        messages: {
            missingFormRoot: 'Native `<form>` elements must use `FormRoot`, for example `<form [formRoot]="form">`.',
        },
        schema: [],
    },
    create: createFormRequiresFormRootRule,
};

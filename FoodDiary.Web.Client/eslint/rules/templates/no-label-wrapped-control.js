/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
const labelWrappedControlNames = new Set(['input', 'select', 'textarea']);

const hasLabelWrappedControl = nodes =>
    (nodes ?? []).some(node => {
        if (node.type === 'Element' && labelWrappedControlNames.has(node.name)) {
            return true;
        }

        if (node.type === 'Element' || node.type === 'Template') {
            return hasLabelWrappedControl(node.children);
        }

        return false;
    });

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Disallow wrapping native form controls inside labels.',
        },
        messages: {
            wrappedControl: 'Place native form controls outside `<label>` and associate them with explicit `for`/`id` attributes.',
        },
        schema: [],
    },
    create(context) {
        return {
            Element(node) {
                if (node.name !== 'label' || !hasLabelWrappedControl(node.children)) {
                    return;
                }

                context.report({
                    node,
                    messageId: 'wrappedControl',
                });
            },
        };
    },
};

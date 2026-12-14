/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
import { getTemplateAttributes, hasTemplateAttribute } from '../../utils/template-attributes.js';

const disabledReasonElementNames = new Set(['fd-ui-button', 'fd-ui-menu-item']);
const disabledReasonAttributeNames = new Set(['disabledReason', 'fdUiHint', 'hint', 'title', 'attr.title', 'aria-describedby']);

const hasDisabledReasonAttribute = node => getTemplateAttributes(node).some(attribute => disabledReasonAttributeNames.has(attribute.name));

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Require fd-ui disabled controls to explain manual disabled states.',
        },
        messages: {
            missingDisabledReason:
                'Manual `[disabled]` on `{{element}}` needs a `disabledReason` or an existing hint/title. Use `[loading]` for operation-in-progress states instead of adding loading flags to `[disabled]`.',
        },
        schema: [],
    },
    create: context => ({
        Element(node) {
            if (!disabledReasonElementNames.has(node.name) || !hasTemplateAttribute(node, 'disabled')) {
                return;
            }

            if (hasDisabledReasonAttribute(node)) {
                return;
            }

            context.report({
                node,
                messageId: 'missingDisabledReason',
                data: {
                    element: node.name,
                },
            });
        },
    }),
};

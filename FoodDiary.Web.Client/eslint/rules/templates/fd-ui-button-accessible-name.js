/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
import { getTemplateAttributes, hasTemplateAttribute } from '../../utils/template-attributes.js';

const isAriaHidden = node =>
    getTemplateAttributes(node).some(
        attribute => attribute.name === 'aria-hidden' && (attribute.value === 'true' || attribute.value?.source === 'true'),
    );

const hasProjectedText = nodes =>
    (nodes ?? []).some(node => {
        if (node.type === 'Text') {
            return Boolean(node.value?.trim());
        }

        if (node.type === 'BoundText') {
            return true;
        }

        if ((node.type === 'Element' || node.type === 'Template') && !isAriaHidden(node)) {
            return hasProjectedText(node.children);
        }

        return false;
    });

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Require accessible names to be passed through the fd-ui-button ariaLabel input.',
        },
        messages: {
            hostAriaLabel: 'Use the fd-ui-button `ariaLabel` input instead of setting `aria-label` on the component host.',
            missingName: 'Icon-only fd-ui-button needs an `ariaLabel` input or visible projected text.',
        },
        schema: [],
    },
    create(context) {
        return {
            Element(node) {
                if (node.name !== 'fd-ui-button') {
                    return;
                }

                const hostAriaLabel = getTemplateAttributes(node).find(attribute => attribute.name === 'aria-label');

                if (hostAriaLabel) {
                    context.report({
                        node: hostAriaLabel,
                        messageId: 'hostAriaLabel',
                    });
                }

                if (hasTemplateAttribute(node, 'icon') && !hasTemplateAttribute(node, 'ariaLabel') && !hasProjectedText(node.children)) {
                    context.report({
                        node,
                        messageId: 'missingName',
                    });
                }
            },
        };
    },
};

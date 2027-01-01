import { getTemplateAttributes, getTemplateLayoutNames } from '../../utils/template-attributes.js';

const presetInputs = new Set(['appearance', 'size', 'variant', 'fill']);
const footerLayout = /^fd-(?:row|stack|align-center|justify-[\w-]+|wrap|ui-actions|ui-actions--[\w-]+)$/;
const footerClass = /^fd-ui-card-footer(?:$|--)/;

function checkButton(context, inputs) {
    if (inputs.has('cardAction')) {
        for (const name of presetInputs) {
            if (inputs.has(name)) {
                context.report({ node: inputs.get(name), messageId: 'presetInput', data: { name } });
            }
        }
        return;
    }

    // An unknown or non-primary variant may represent a different button palette.
    const literal = name => {
        const value = inputs.get(name)?.value;
        return typeof value === 'string' ? value : value?.ast?.value;
    };
    if (
        literal('size') === 'sm' &&
        literal('fill') === 'outline' &&
        literal('appearance') === 'compact-action' &&
        (!inputs.has('variant') || literal('variant') === 'primary')
    ) {
        context.report({ node: inputs.get('appearance'), messageId: 'outlineCopy' });
    }
}

export default {
    meta: {
        type: 'problem',
        docs: { description: 'Keep card action appearance and footer layout on their UI kit presets.' },
        schema: [],
        messages: {
            presetInput: 'Remove `{{name}}`. `cardAction` sets the appearance, size, variant and fill.',
            outlineCopy: 'Use `cardAction="outline"` for a compact primary outline button.',
            footerClass: 'Use `fdUiCardFooter` to control the action layout. Remove `{{name}}`.',
            missingFooter: 'Use `fdUiCardDivider` on the element with `fdUiCardFooter`.',
        },
    },
    create: context => ({
        Element(node) {
            const attributes = getTemplateAttributes(node);
            // A binding such as [class.size] is not a button input.
            const inputs = new Map(attributes.map(attribute => [attribute.keySpan?.toString() ?? attribute.name, attribute]));
            if (node.name === 'fd-ui-button') {
                checkButton(context, inputs);
            }
            const footer = inputs.has('fdUiCardFooter');
            if (!footer && inputs.has('fdUiCardDivider')) {
                context.report({ node: inputs.get('fdUiCardDivider'), messageId: 'missingFooter' });
            }
            for (const attribute of attributes) {
                const name = getTemplateLayoutNames(attribute, 'class').find(
                    item => footerClass.test(item) || (footer && footerLayout.test(item)),
                );
                if (name) {
                    context.report({ node: attribute, messageId: 'footerClass', data: { name } });
                }
            }
        },
    }),
};

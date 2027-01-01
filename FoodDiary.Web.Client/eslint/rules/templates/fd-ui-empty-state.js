import { getTemplateAttributes, getTemplateLayoutNames } from '../../utils/template-attributes.js';

const host = 'fd-ui-empty-state';
const slots = new Set(['fdUiEmptyIllustration', 'fdUiEmptyAction', 'fdUiEmptyPlaceholder']);
const layoutClass = /^fd-(?:stack|row|grid|wrap|inline-center|(?:gap|align|justify)-[\w-]+)$/;
const layoutStyle = /^(?:display|(?:column-|row-)?gap|grid-template|align-items|justify-content|flex-direction|padding)(?:$|-)/;
const key = attribute => attribute.keySpan?.toString() ?? attribute.name;
const literal = attribute => (typeof attribute?.value === 'string' ? attribute.value : attribute?.value.ast?.value);

function checkHost(context, attributes) {
    const appearance = attributes.find(attribute => key(attribute) === 'appearance');
    const card = literal(appearance) === 'card';
    for (const attribute of attributes) {
        if (!card) {
            if ((!appearance || literal(appearance) !== undefined) && ['inlineAction', 'caption'].includes(key(attribute))) {
                context.report({ node: attribute, messageId: 'cardOnly', data: { name: key(attribute) } });
            }
            continue;
        }
        const name =
            getTemplateLayoutNames(attribute, 'class').find(item => layoutClass.test(item)) ??
            getTemplateLayoutNames(attribute, 'style').find(item => layoutStyle.test(item));
        if (name) {
            context.report({ node: attribute, messageId: 'layout', data: { name } });
        }
    }
}

function checkSlot(context, node, attribute, projected) {
    const name = key(attribute);
    const parent = node.parent;
    if (parent.name !== host) {
        context.report({ node: attribute, messageId: 'misplaced', data: { name } });
        return;
    }
    const used = projected.get(parent) ?? new Map();
    if (used.has(name)) {
        context.report({ node: attribute, messageId: 'duplicate', data: { name } });
    } else if ([...used.values()].includes(node)) {
        context.report({ node: attribute, messageId: 'ambiguous' });
    } else if (name === 'fdUiEmptyIllustration') {
        const icon = getTemplateAttributes(parent).find(input => key(input) === 'icon');
        if (icon && literal(icon) !== null) {
            context.report({ node: icon, messageId: 'icon' });
        }
    }
    used.set(name, node);
    projected.set(parent, used);
}

export default {
    meta: {
        type: 'problem',
        docs: { description: 'Keep illustrated empty states and their actions on the UI kit layout.' },
        schema: [],
        messages: {
            layout: 'The card empty state owns its layout. Remove `{{name}}`.',
            cardOnly: 'Use `{{name}}` with `appearance="card"`.',
            misplaced: 'Place `{{name}}` on a direct child of `fd-ui-empty-state`.',
            duplicate: 'Provide a single child for `{{name}}`.',
            ambiguous: 'Use a separate child for each empty state slot.',
            icon: 'Remove the icon input when projecting a custom illustration.',
        },
    },
    create(context) {
        const projected = new WeakMap();
        return {
            Element(node) {
                const attributes = getTemplateAttributes(node);
                if (node.name === host) {
                    checkHost(context, attributes);
                }
                for (const attribute of attributes) {
                    if (slots.has(key(attribute))) {
                        checkSlot(context, node, attribute, projected);
                    }
                }
            },
        };
    },
};

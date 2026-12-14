import { getTemplateAttributes } from '../../utils/template-attributes.js';

function attribute(node, name) {
    const value = getTemplateAttributes(node).find(item => item.name === name)?.value;
    if (typeof value === 'string') {
        return value.trim();
    }
    if (value?.ast.type === 'LiteralPrimitive') {
        return String(value.ast.value ?? '').trim();
    }
    // A bound field identifier and a literal ID with the same spelling do not necessarily refer to the same element.
    return value ? `[${value.source.trim()}]` : undefined;
}

function isIconOnly(node) {
    const children = node.children.filter(child => child.type !== 'Text' || child.value.trim());
    return children.length > 0 && children.every(child => child.name === 'fd-ui-icon' && attribute(child, 'decorative') !== 'false');
}

function needsLabel(node) {
    if (node.name === 'input') {
        return !['hidden', 'file', 'button', 'submit', 'reset', 'image'].includes(attribute(node, 'type'));
    }
    return node.name === 'textarea' || node.name === 'select';
}

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            button: 'Give the icon button visible text, aria-label or aria-labelledby. A decorative icon supplies no name.',
            field: 'Associate the field with a label using matching for/id values, aria-label or aria-labelledby.',
        },
    },
    create(context) {
        const labels = new Set();
        const fields = [];
        return {
            Element(node) {
                if (node.name === 'label') {
                    const target = attribute(node, 'for');
                    if (target) {
                        labels.add(target);
                    }
                    return;
                }
                if (node.name !== 'button' && !needsLabel(node)) {
                    return;
                }
                if (attribute(node, 'aria-label') || attribute(node, 'aria-labelledby')) {
                    return;
                }
                if (node.name !== 'button') {
                    fields.push(node);
                } else if (isIconOnly(node)) {
                    context.report({ node, messageId: 'button' });
                }
            },
            'Program:exit'() {
                for (const field of fields) {
                    if (!labels.has(attribute(field, 'id'))) {
                        context.report({ node: field, messageId: 'field' });
                    }
                }
            },
        };
    },
};

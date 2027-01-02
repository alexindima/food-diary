export const getTemplateAttributes = node => [...(node.attributes ?? []), ...(node.inputs ?? [])];

export const hasTemplateAttribute = (node, name) => getTemplateAttributes(node).some(attribute => attribute.name === name);

// Inspect explicit names and literals only. A signal's value is not known at lint time.
function layoutNames(value, kind) {
    switch (value?.type) {
        case 'ParenthesizedExpression': {
            return layoutNames(value.expression, kind);
        }
        case 'Conditional': {
            return [...layoutNames(value.trueExp, kind), ...layoutNames(value.falseExp, kind)];
        }
        case 'LiteralArray': {
            return value.expressions.flatMap(item => layoutNames(item, kind));
        }
        case 'LiteralMap': {
            return value.keys.map(item => item.key);
        }
    }
    const text = typeof value === 'string' ? value : value?.value;
    if (typeof text !== 'string') {
        return [];
    }
    return kind === 'class' ? text.split(/\s+/) : text.split(';').map(item => item.split(':')[0].trim());
}

export function getTemplateLayoutNames(attribute, kind) {
    const [key, name] = (attribute.keySpan?.toString() ?? attribute.name).replace(/^attr\./, '').split('.');
    if (key !== kind && key !== (kind === 'class' ? 'ngClass' : 'ngStyle')) {
        return [];
    }
    return name ? [name] : layoutNames(attribute.value?.ast ?? attribute.value, kind);
}

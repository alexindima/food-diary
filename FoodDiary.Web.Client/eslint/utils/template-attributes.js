export const getTemplateAttributes = node => [...(node.attributes ?? []), ...(node.inputs ?? [])];

export const hasTemplateAttribute = (node, name) => getTemplateAttributes(node).some(attribute => attribute.name === name);

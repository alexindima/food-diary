/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
export const getTemplateAttributes = node => [...(node.attributes ?? []), ...(node.inputs ?? [])];

export const hasTemplateAttribute = (node, name) => getTemplateAttributes(node).some(attribute => attribute.name === name);

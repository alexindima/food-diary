// Only count exact declarations in the same block. Child selectors and partial overrides are independent.
export function hasDeclarations(rule, expected) {
    const matches = new Set();
    for (const node of rule.nodes) {
        if (node.type === 'decl' && expected.has(node.prop) && expected.get(node.prop) === node.value.replaceAll(/\s/g, '')) {
            matches.add(node.prop);
        }
    }
    return matches.size === expected.size;
}

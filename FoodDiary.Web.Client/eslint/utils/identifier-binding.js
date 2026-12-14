/** Resolve the identifier at its use site, including import aliases and shadowed names. */
export function bindingOf(sourceCode, identifier) {
    for (let scope = sourceCode.getScope(identifier); scope; scope = scope.upper) {
        const variable = scope.set.get(identifier.name);
        if (variable) {
            return variable.defs[0];
        }
    }
    return;
}

export function importedName(source, callee, moduleName) {
    const namespace = callee.type === 'MemberExpression' && !callee.computed;
    const identifier = namespace ? callee.object : callee;
    if (identifier.type !== 'Identifier') {
        return;
    }
    const binding = bindingOf(source, identifier);
    if (binding?.type !== 'ImportBinding' || binding.parent.source.value !== moduleName) {
        return;
    }
    if (namespace) {
        return binding.node.type === 'ImportNamespaceSpecifier' ? callee.property.name : undefined;
    }
    return binding.node.imported?.name;
}

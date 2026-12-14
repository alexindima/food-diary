/** Resolve the identifier at its use site, including import aliases and shadowed names. */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- JavaScript helper returns the parser's binding or undefined.
export function bindingOf(sourceCode, identifier) {
    for (let scope = sourceCode.getScope(identifier); scope; scope = scope.upper) {
        const variable = scope.set.get(identifier.name);
        if (variable) {
            return variable.defs[0];
        }
    }
    return;
}

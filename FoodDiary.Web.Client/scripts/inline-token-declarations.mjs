import ts from 'typescript';

export function inlineTokenDeclarations(file, source) {
    if (!file.endsWith('.ts') || /\.(?:spec|test)\.ts$/u.test(file) || !source.includes('setProperty')) {
        return [];
    }

    const tokens = new Set();
    function visit(node) {
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
            const { name, expression: target } = node.expression;
            const [property, value] = node.arguments;
            if (
                name.text === 'setProperty' &&
                ts.isPropertyAccessExpression(target) &&
                target.name.text === 'style' &&
                property &&
                ts.isStringLiteralLike(property) &&
                property.text.startsWith('--fd-') &&
                value &&
                value.kind !== ts.SyntaxKind.NullKeyword &&
                !(ts.isStringLiteralLike(value) && value.text === '')
            ) {
                tokens.add(property.text);
            }
        }
        ts.forEachChild(node, visit);
    }
    visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest));
    return tokens;
}

/* eslint-disable @typescript-eslint/explicit-function-return-type -- This shared JavaScript helper inspects TypeScript compiler nodes. */
import ts from 'typescript';

const featureSource = /(?:^|\/)(?:src\/app\/(?:components\/shared|features)|projects\/fooddiary-admin\/src\/app\/features)\//u;
const writableSignals = new Set(['signal', 'linkedSignal']);
const importsBySource = new WeakMap();

function angularImports(source) {
    if (importsBySource.has(source)) {
        return importsBySource.get(source);
    }
    const names = new Map();
    const namespaces = new Set();
    for (const statement of source.statements.filter(ts.isImportDeclaration)) {
        const bindings = statement.importClause?.namedBindings;
        if (!bindings) {
            continue;
        }
        const core = statement.moduleSpecifier.text === '@angular/core';
        if (ts.isNamedImports(bindings)) {
            for (const specifier of bindings.elements) {
                const imported = specifier.propertyName ?? specifier.name;
                names.set(specifier.name.text, core ? imported.text : null);
            }
        } else if (core) {
            namespaces.add(bindings.name.text);
        }
    }
    const imports = { names, namespaces };
    importsBySource.set(source, imports);
    return imports;
}

function angularName(expression) {
    const { names, namespaces } = angularImports(expression.getSourceFile());
    if (ts.isIdentifier(expression)) {
        return names.has(expression.text) ? names.get(expression.text) : expression.text;
    }
    if (ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.expression) && namespaces.has(expression.expression.text)) {
        return expression.name.text;
    }
    return;
}

export function angularDecorator(declaration, name) {
    const decorators = ts.getDecorators(declaration) ?? [];
    return decorators
        .map(decorator => decorator.expression)
        .find(expression => ts.isCallExpression(expression) && angularName(expression.expression) === name);
}

function usesWritableSignal(node) {
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
        return false;
    }
    if (ts.isCallExpression(node) && writableSignals.has(angularName(node.expression))) {
        return true;
    }
    return ts.forEachChild(node, usesWritableSignal);
}

// Both checks must still see a facade when either half of its naming convention drifts.
export function isStatefulFeatureFacade(path, declaration) {
    if (!featureSource.test(path) || /\.(?:spec|stories)\.ts$/u.test(path)) {
        return false;
    }
    const facade = path.endsWith('.facade.ts') || declaration.name?.text.endsWith('Facade');
    return facade && declaration.members.some(usesWritableSignal);
}

function providesFallback(property) {
    if (ts.isSpreadAssignment(property)) {
        return true;
    }
    const key = property.name;
    const name = ts.isComputedPropertyName(key) ? key.expression : key;
    if (name.text !== 'providedIn') {
        return false;
    }
    return !ts.isPropertyAssignment(property) || property.initializer.kind !== ts.SyntaxKind.NullKeyword;
}

export function hasProvidedInFallback(injectable) {
    return injectable.arguments.some(argument => !ts.isObjectLiteralExpression(argument) || argument.properties.some(providesFallback));
}

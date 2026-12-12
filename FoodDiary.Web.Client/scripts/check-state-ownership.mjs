import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import { angularDecorator, hasProvidedInFallback, isStatefulFeatureFacade } from '../eslint-rules/angular-source.js';

const SOURCE_ROOTS = ['src/app', 'projects/fooddiary-admin/src/app'];

export function findStateOwnershipViolations(files) {
    const sources = files.map(file => ({
        ...file,
        source: ts.createSourceFile(file.path, file.content, ts.ScriptTarget.Latest, true),
    }));
    const providerNames = collectExplicitProviderNames(sources);
    const violations = [];

    for (const { path, source } of sources) {
        const normalizedPath = path.replaceAll('\\', '/');
        for (const declaration of source.statements.filter(ts.isClassDeclaration)) {
            const className = declaration.name?.text;
            if (className === undefined || !isStatefulFeatureFacade(normalizedPath, declaration)) {
                continue;
            }

            const injectable = angularDecorator(declaration, 'Injectable');
            if (!injectable || angularDecorator(declaration, 'Service')) {
                violations.push(`${normalizedPath}: stateful feature facade ${className} must use @Injectable(), not a root @Service().`);
            }
            if (injectable && hasProvidedInFallback(injectable)) {
                violations.push(
                    `${normalizedPath}: stateful feature facade ${className} must not declare a providedIn fallback; use its explicit owner provider.`,
                );
            }
            if (!providerNames.has(className)) {
                violations.push(
                    `${normalizedPath}: stateful feature facade ${className} needs an explicit route/page/dialog/component provider.`,
                );
            }
        }
    }

    return violations;
}

function collectExplicitProviderNames(sources) {
    const names = new Set();
    for (const { path, source } of sources) {
        if (/\.(?:spec|stories)\.ts$/u.test(path)) {
            continue;
        }
        visit(source, node => {
            if (
                !ts.isPropertyAssignment(node) ||
                node.name.getText(source) !== 'providers' ||
                !ts.isArrayLiteralExpression(node.initializer)
            ) {
                return;
            }
            for (const provider of node.initializer.elements) {
                if (ts.isIdentifier(provider)) {
                    names.add(provider.text);
                } else if (ts.isObjectLiteralExpression(provider)) {
                    const provideProperty = provider.properties.find(
                        property => ts.isPropertyAssignment(property) && property.name.getText(source) === 'provide',
                    );
                    if (
                        provideProperty !== undefined &&
                        ts.isPropertyAssignment(provideProperty) &&
                        ts.isIdentifier(provideProperty.initializer)
                    ) {
                        names.add(provideProperty.initializer.text);
                    }
                }
            }
        });
    }
    return names;
}

function visit(root, callback) {
    walk(root);
    function walk(node) {
        callback(node);
        ts.forEachChild(node, walk);
    }
}

function loadWorkspaceFiles() {
    return SOURCE_ROOTS.flatMap(root =>
        [...walk(root)]
            .filter(file => extname(file) === '.ts')
            .map(file => ({ path: displayPath(file), content: readFileSync(file, 'utf8') })),
    );
}

function* walk(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) {
            yield* walk(path);
        } else {
            yield path;
        }
    }
}

function displayPath(file) {
    return relative(process.cwd(), file).replaceAll('\\', '/');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const violations = findStateOwnershipViolations(loadWorkspaceFiles());
    if (violations.length > 0) {
        console.error('State ownership guard failed:');
        for (const violation of violations) {
            console.error(`- ${violation}`);
        }
        process.exitCode = 1;
    } else {
        console.log('State ownership guard passed (stateful feature facades are scoped explicitly).');
    }
}

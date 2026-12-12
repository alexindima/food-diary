/* eslint-disable @typescript-eslint/explicit-function-return-type -- Local JavaScript rules use the TypeScript parser supplied by ESLint. */
import { relative, resolve } from 'node:path';

import ts from 'typescript';

import { angularDecorator, hasProvidedInFallback, isStatefulFeatureFacade } from './angular-source.js';

function filePath(context) {
    return relative(context.cwd, resolve(context.cwd, context.physicalFilename)).replaceAll('\\', '/');
}

function classDeclaration(context, node) {
    return context.sourceCode.parserServices.esTreeNodeToTSNodeMap.get(node);
}

function fileForClass(name, role) {
    const stem = name
        .slice(0, -role.length)
        .replaceAll(/([A-Z])([A-Z][a-z])/gu, '$1-$2')
        .replaceAll(/([a-z0-9])([A-Z])/gu, '$1-$2')
        .toLowerCase();
    return `${stem}.${role.toLowerCase()}.ts`;
}

export const angularFileName = {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            fileName: 'Place {{name}} in {{expected}} so its filename matches its role.',
            facadeClass: 'Declare a matching class ending in Facade in {{file}}.',
        },
    },
    create(context) {
        const file = filePath(context).split('/').at(-1);
        let hasFacade = false;
        return {
            ClassDeclaration(node) {
                const name = node.id?.name;
                const role = ['Facade', 'Service'].find(suffix => name?.endsWith(suffix));
                if (!role) {
                    return;
                }
                hasFacade ||= role === 'Facade';
                const expected = fileForClass(name, role);
                if (file !== expected) {
                    context.report({ node: node.id, messageId: 'fileName', data: { name, expected } });
                }
            },
            'Program:exit'(node) {
                if (!hasFacade && file.endsWith('.facade.ts')) {
                    context.report({ node, messageId: 'facadeClass', data: { file } });
                }
            },
        };
    },
};

// The routed page extends ProductListBaseComponent and deliberately shares its layout.
// Template lint must check this file against the page, not the adjacent abstract directive.
export const sharedComponentTemplates = new Map([
    ['src/app/features/products/pages/list/product-list-page.ts', '../../components/list/product-list-base/product-list-base.html'],
]);

function templateUrl(component) {
    const metadata = component.arguments[0];
    if (!metadata || !ts.isObjectLiteralExpression(metadata)) {
        return;
    }
    const property = metadata.properties.find(item => ts.isPropertyAssignment(item) && item.name.text === 'templateUrl');
    if (property && ts.isStringLiteralLike(property.initializer)) {
        return property.initializer.text;
    }
    return;
}

export const componentTemplate = {
    meta: {
        type: 'problem',
        schema: [],
        messages: { adjacentTemplate: 'Keep the template beside its component and set templateUrl to {{expected}}.' },
    },
    create(context) {
        const path = filePath(context);
        const expected = `./${path.split('/').at(-1).replace(/\.ts$/u, '.html')}`;
        return {
            ClassDeclaration(node) {
                const component = angularDecorator(classDeclaration(context, node), 'Component');
                if (!component) {
                    return;
                }
                const template = templateUrl(component);
                if (template !== expected && (!template || template !== sharedComponentTemplates.get(path))) {
                    context.report({ node, messageId: 'adjacentTemplate', data: { expected } });
                }
            },
        };
    },
};

export const oneComponentPerFile = {
    meta: {
        type: 'problem',
        schema: [],
        messages: { extraComponent: 'Move this Angular component to its own TypeScript file beside its template.' },
    },
    create(context) {
        let seenComponent = false;
        return {
            ClassDeclaration(node) {
                if (!angularDecorator(classDeclaration(context, node), 'Component')) {
                    return;
                }
                if (seenComponent) {
                    context.report({ node, messageId: 'extraComponent' });
                }
                seenComponent = true;
            },
        };
    },
};

export const noRootStatefulFeatureFacade = {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            rootStatefulFacade:
                'Stateful feature facades must use @Injectable() and an explicit route/page/dialog/component provider without a root fallback.',
        },
    },
    create(context) {
        const path = filePath(context);
        return {
            ClassDeclaration(node) {
                const declaration = classDeclaration(context, node);
                if (!isStatefulFeatureFacade(path, declaration)) {
                    return;
                }
                const injectable = angularDecorator(declaration, 'Injectable');
                if (!injectable || angularDecorator(declaration, 'Service') || hasProvidedInFallback(injectable)) {
                    context.report({ node, messageId: 'rootStatefulFacade' });
                }
            },
        };
    },
};

/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/explicit-member-accessibility -- JavaScript has no TypeScript return annotations or public modifiers. */
import { dirname, resolve } from 'node:path';

import { Call, CombinedRecursiveAstVisitor, SafeCall, TmplAstBoundEvent } from '@angular/compiler';
import { NgtscProgram, readConfiguration } from '@angular/compiler-cli';
import ts from 'typescript';

import { clientRoot as root } from '../../scopes.js';
import { sharedComponentTemplates } from '../../utils/angular-component-templates.js';
import { angularDecorator } from '../../utils/angular-source.js';

const sharedOwners = new Map(
    [...sharedComponentTemplates].map(([source, url]) => [resolve(root, dirname(source), url), resolve(root, source)]),
);

function isApplicationMethod(declaration) {
    return (
        declaration &&
        ts.isMethodDeclaration(declaration) &&
        ts.isClassLike(declaration.parent) &&
        !declaration.getSourceFile().isDeclarationFile
    );
}

// Array.concat allocates on every check. String.concat and methods on other
// types have different contracts, even though they share the same spelling.
function isArrayConcat(types, declaration) {
    return (
        ts.isMethodSignature(declaration) &&
        declaration.name.getText() === 'concat' &&
        types.isArrayType(types.getTypeAtLocation(declaration.parent))
    );
}

function unwrapParentheses(expression) {
    let current = expression;
    while (current && ts.isParenthesizedExpression(current)) {
        current = current.expression;
    }
    return current;
}

function returnedExpression(body) {
    if (!ts.isBlock(body)) {
        return body;
    }
    const [statement] = body.statements;
    return body.statements.length === 1 && ts.isReturnStatement(statement) ? statement.expression : undefined;
}

// Only follow a direct invocation or Function.bind. Ordinary callbacks, signal
// reads and bindings to built-ins do not resolve to application class methods.
function forwardedMethod(initializer) {
    if (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer)) {
        const expression = unwrapParentheses(returnedExpression(initializer.body));
        return expression && ts.isCallExpression(expression) ? expression.expression : undefined;
    }
    if (
        ts.isCallExpression(initializer) &&
        ts.isPropertyAccessExpression(initializer.expression) &&
        initializer.expression.name.text === 'bind'
    ) {
        return initializer.expression.expression;
    }
    return;
}

function forwardsApplicationMethod(types, declaration) {
    if (!ts.isPropertyDeclaration(declaration) || !declaration.initializer) {
        return false;
    }
    const target = unwrapParentheses(forwardedMethod(unwrapParentheses(declaration.initializer)));
    return target && isApplicationMethod(types.getSymbolAtLocation(target)?.valueDeclaration);
}

// Resolve the callable declaration rather than matching signal names or arity.
// Unknown bindings belong to strictTemplates.
function applicationMethod(checker, types, component, receiver) {
    const symbol = checker.getSymbolOfNode(receiver, component);
    const declaration = symbol && checker.getTsSymbolOfSymbol(symbol)?.valueDeclaration;
    if (!declaration) {
        return;
    }
    if (isApplicationMethod(declaration) || isArrayConcat(types, declaration) || forwardsApplicationMethod(types, declaration)) {
        return declaration.name.getText();
    }
    return;
}

// Angular's combined visitor traverses the iterable and body but skips the track
// expression. Event handlers likewise run in a different context from bindings.
class BindingVisitor extends CombinedRecursiveAstVisitor {
    constructor(checker, types, component) {
        super();
        this.checker = checker;
        this.types = types;
        this.component = component;
        this.calls = new Map();
    }

    visit(node) {
        if (node instanceof TmplAstBoundEvent) {
            return;
        }
        if (node instanceof Call || node instanceof SafeCall) {
            const name = applicationMethod(this.checker, this.types, this.component, node.receiver);
            if (name) {
                const { start, end } = node.sourceSpan;
                this.calls.set(start, { name, start, end });
            }
        }
        super.visit(node);
    }
}

function companion(template) {
    return sharedOwners.get(template) ?? template.replace(/\.html$/u, '.ts');
}

function analyze(templates, currentFile, text) {
    const { options } = readConfiguration(resolve(root, 'tsconfig.app.json'));
    // Angular exposes the template checker behind this compiler option. Exercise
    // the actual ESLint configuration on upgrades in verify-template-lint.mjs.
    const settings = { ...options, noEmit: true, _enableTemplateTypeChecker: true };
    const host = ts.createCompilerHost(settings, true);
    const resources = new Map();
    host.readResource = file => {
        const path = resolve(file);
        const content = path === currentFile ? text : ts.sys.readFile(path);
        resources.set(path, content);
        return content;
    };
    const program = new NgtscProgram(templates.map(companion), settings, host);
    const checker = program.compiler.getTemplateTypeChecker();
    checker.generateAllTypeCheckBlocks();
    const types = program.compiler.getCurrentProgram().getTypeChecker();
    const results = new Map();
    for (const template of templates) {
        const source = program.getTsProgram().getSourceFile(companion(template));
        const component = source?.statements.find(node => ts.isClassDeclaration(node) && angularDecorator(node, 'Component'));
        const nodes = component && checker.getTemplate(component);
        if (nodes) {
            const visitor = new BindingVisitor(checker, types, component);
            for (const node of nodes) {
                visitor.visit(node);
            }
            results.set(template, { text: resources.get(template), issues: [...visitor.calls.values()] });
        }
    }
    return results;
}

// Share one compiler pass across an ESLint batch without retaining the program.
// Consume each result once. Re-linting an edited buffer must resolve types afresh.
let pending;
function diagnostics(file, text) {
    if (!ts.sys.fileExists(companion(file))) {
        return [];
    }
    if (!pending) {
        const templates = ts.sys
            .readDirectory(root, ['.html'], [], ['src/app/**/*.html', 'projects/*/src/**/*.html'])
            .map(path => resolve(path))
            .filter(path => ts.sys.fileExists(companion(path)));
        if (templates.includes(file)) {
            pending = analyze(templates, file, text);
        }
    }
    const result = pending?.get(file);
    pending?.delete(file);
    if (result?.text === text) {
        return result.issues;
    }
    return analyze([file], file, text).get(file)?.issues ?? [];
}

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            method: 'Move {{name}}() out of the template binding. Use computed() for reactive state or a pure pipe for arguments.',
        },
    },
    create(context) {
        return {
            Program() {
                const { sourceCode } = context;
                for (const { start, end, name } of diagnostics(resolve(context.physicalFilename), sourceCode.text)) {
                    context.report({
                        loc: { start: sourceCode.getLocFromIndex(start), end: sourceCode.getLocFromIndex(end) },
                        messageId: 'method',
                        data: { name },
                    });
                }
            },
        };
    },
};

/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/explicit-member-accessibility -- JavaScript has no TypeScript return annotations or public modifiers. */
import { dirname, resolve } from 'node:path';

import { Call, CombinedRecursiveAstVisitor, SafeCall, TmplAstBoundEvent } from '@angular/compiler';
import { NgtscProgram, readConfiguration } from '@angular/compiler-cli';
import ts from 'typescript';

import { sharedComponentTemplates } from './angular-architecture.js';
import { angularDecorator } from './angular-source.js';

const root = resolve(import.meta.dirname, '..');
const sharedOwners = new Map(
    [...sharedComponentTemplates].map(([source, url]) => [resolve(root, dirname(source), url), resolve(root, source)]),
);

// Ask about the callable itself, not its spelling, arity or return type. Signal,
// InputSignal, ModelSignal, queries and Signal Forms have callable types, not
// class method declarations. Unknown bindings belong to strictTemplates.
function applicationMethod(checker, component, receiver) {
    const symbol = checker.getSymbolOfNode(receiver, component);
    if (!symbol) {
        return;
    }
    const declaration = checker.getTsSymbolOfSymbol(symbol)?.valueDeclaration;
    if (!declaration || !ts.isMethodDeclaration(declaration) || !ts.isClassLike(declaration.parent)) {
        return;
    }
    if (declaration.getSourceFile().isDeclarationFile) {
        return;
    }
    return declaration.name.getText();
}

// Angular's combined visitor traverses the iterable and body but skips the track
// expression. Event handlers likewise run in a different context from bindings.
class BindingVisitor extends CombinedRecursiveAstVisitor {
    constructor(checker, component) {
        super();
        this.checker = checker;
        this.component = component;
        this.calls = new Map();
    }

    visit(node) {
        if (node instanceof TmplAstBoundEvent) {
            return;
        }
        if (node instanceof Call || node instanceof SafeCall) {
            const name = applicationMethod(this.checker, this.component, node.receiver);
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
    const results = new Map();
    for (const template of templates) {
        const source = program.getTsProgram().getSourceFile(companion(template));
        const component = source?.statements.find(node => ts.isClassDeclaration(node) && angularDecorator(node, 'Component'));
        const nodes = component && checker.getTemplate(component);
        if (nodes) {
            const visitor = new BindingVisitor(checker, component);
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

/* eslint-disable @typescript-eslint/explicit-function-return-type -- JavaScript rule uses the TypeScript parser's AST shapes. */
import { bindingOf } from './identifier-binding.js';

function imported(source, identifier, moduleName, name) {
    if (identifier?.type !== 'Identifier') {
        return false;
    }
    const binding = bindingOf(source, identifier);
    return binding?.parent?.source?.value === moduleName && binding.node.imported?.name === name;
}

function isTranslator(source, initializer) {
    return (
        initializer?.type === 'CallExpression' &&
        imported(source, initializer.callee, '@angular/core', 'inject') &&
        imported(source, initializer.arguments[0], '@ngx-translate/core', 'TranslateService')
    );
}

function isArrayProjection(callback) {
    const parent = callback.parent;
    return (
        parent.type === 'CallExpression' &&
        parent.arguments[0] === callback &&
        parent.callee.type === 'MemberExpression' &&
        ['map', 'flatMap'].includes(parent.callee.property.name)
    );
}

function isPresentationBuilder(node) {
    return (
        node.type === 'CallExpression' &&
        node.callee.type === 'Identifier' &&
        /^(?:build|format)[A-Z]/u.test(node.callee.name) &&
        /(?:Options|ViewModel|Items|Meta)$/u.test(node.callee.name)
    );
}

function isConstructorBody(node) {
    return node.type === 'FunctionExpression' && node.parent.type === 'MethodDefinition' && node.parent.kind === 'constructor';
}

function isEagerCallback(node) {
    return node.type === 'ArrowFunctionExpression' && (isArrayProjection(node) || isPresentationBuilder(node.parent));
}

// Only follow eager projections and the synchronous presentation builders.
// A computed value, subscription or event callback may evaluate later.
function eagerPresentation(node) {
    let builder;
    for (let parent = node.parent; parent; parent = parent.parent) {
        if (isPresentationBuilder(parent)) {
            builder = parent;
        }
        if (parent.type === 'PropertyDefinition') {
            return builder ?? (/Options$/iu.test(parent.key.name) ? parent.key : undefined);
        }
        if (isEagerCallback(parent)) {
            continue;
        }
        if (isConstructorBody(parent)) {
            return builder;
        }
        if (parent.type.endsWith('FunctionExpression') || parent.type === 'FunctionDeclaration') {
            return;
        }
    }
    return;
}

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            staticOptions:
                'Translated labels created once can retain the previous language. Derive them in computed() using the current language signal.',
        },
    },
    create(context) {
        const seen = new WeakSet();
        return {
            'CallExpression[callee.property.name="instant"]'(node) {
                const target = eagerPresentation(node);
                if (!target || seen.has(target)) {
                    return;
                }
                const receiver = node.callee.object;
                const source = context.sourceCode;
                const initializer =
                    receiver.type === 'Identifier' ? bindingOf(source, receiver)?.node.init : fieldOf(source, receiver)?.value;
                if (isTranslator(source, initializer)) {
                    seen.add(target);
                    context.report({ node: target, messageId: 'staticOptions' });
                }
            },
        };
    },
};

function fieldOf(source, expression) {
    if (expression?.type !== 'MemberExpression' || expression.object.type !== 'ThisExpression' || expression.computed) {
        return;
    }
    const body = source.getAncestors(expression).findLast(parent => parent.type === 'ClassBody');
    return body?.body.find(member => member.type === 'PropertyDefinition' && member.key.name === expression.property.name);
}

function isStringConversion(node) {
    return node.callee.type === 'Identifier' && node.callee.name === 'String' && node.arguments.length === 1;
}

// Inspect values evaluated now. Leave lazy callbacks and unrelated service methods alone.
function translatedValue(source, node) {
    if (node.type === 'ConditionalExpression') {
        return translatedValue(source, node.consequent) || translatedValue(source, node.alternate);
    }
    if (node.type === 'ObjectExpression') {
        return node.properties.some(property => property.type === 'Property' && translatedValue(source, property.value));
    }
    if (node.type !== 'CallExpression') {
        return false;
    }
    if (isStringConversion(node)) {
        return translatedValue(source, node.arguments[0]);
    }
    if (node.callee.property?.name !== 'instant') {
        return false;
    }
    const translator = fieldOf(source, node.callee.object);
    return isTranslator(source, translator?.value);
}

export const noTranslatedSignalSnapshot = {
    meta: {
        type: 'problem',
        schema: [],
        messages: { snapshot: 'Store the translation key and parameters in the signal, then translate in a computed value or template.' },
    },
    create(context) {
        const source = context.sourceCode;
        return {
            'CallExpression[callee.property.name="set"][arguments.length=1]'(node) {
                const value = node.arguments[0];
                const target = fieldOf(source, node.callee.object)?.value;
                if (
                    translatedValue(source, value) &&
                    target?.type === 'CallExpression' &&
                    imported(source, target.callee, '@angular/core', 'signal')
                ) {
                    context.report({ node: value, messageId: 'snapshot' });
                }
            },
        };
    },
};

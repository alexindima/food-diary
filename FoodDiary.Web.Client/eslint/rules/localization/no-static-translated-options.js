/* eslint-disable @typescript-eslint/explicit-function-return-type -- JavaScript rule uses the TypeScript parser's AST shapes. */
import { bindingOf } from '../../utils/identifier-binding.js';
import { fieldOf, isTranslator } from '../../utils/translation-source.js';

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

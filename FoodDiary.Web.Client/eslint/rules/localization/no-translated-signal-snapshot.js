/* eslint-disable @typescript-eslint/explicit-function-return-type -- JavaScript rule uses the TypeScript parser's AST shapes. */
import { fieldOf, imported, isTranslator } from '../../utils/translation-source.js';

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

export default {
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

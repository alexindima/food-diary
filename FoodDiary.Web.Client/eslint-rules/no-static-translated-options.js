/* eslint-disable @typescript-eslint/explicit-function-return-type -- JavaScript rule uses the TypeScript parser's AST shapes. */
import { bindingOf } from './identifier-binding.js';

function imported(source, identifier, moduleName, name) {
    if (identifier?.type !== 'Identifier') {
        return false;
    }
    const binding = bindingOf(source, identifier);
    return binding?.parent?.source?.value === moduleName && binding.node.imported?.name === name;
}

function isTranslator(source, declaration) {
    const initializer = declaration.value;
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

// Only eager option lists. Computed signals and callbacks such as event handlers
// evaluate after construction and can read the current language.
function optionsField(node) {
    for (let parent = node.parent; parent; parent = parent.parent) {
        if (parent.type === 'PropertyDefinition') {
            return /Options$/iu.test(parent.key.name) ? parent : undefined;
        }
        if (parent.type === 'ArrowFunctionExpression' && isArrayProjection(parent)) {
            continue;
        }
        if (parent.type.endsWith('FunctionExpression') || parent.type === 'MethodDefinition') {
            break;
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
                'Translated options created once can retain the previous language. Build the options in computed() using the current language signal.',
        },
    },
    create(context) {
        const seen = new WeakSet();
        return {
            'CallExpression[callee.property.name="instant"][callee.object.object.type="ThisExpression"]'(node) {
                const field = optionsField(node);
                if (!field || seen.has(field)) {
                    return;
                }
                const name = node.callee.object.property.name;
                const translator = field.parent.body.find(member => member.type === 'PropertyDefinition' && member.key.name === name);
                if (translator && isTranslator(context.sourceCode, translator)) {
                    seen.add(field);
                    context.report({ node: field.key, messageId: 'staticOptions' });
                }
            },
        };
    },
};

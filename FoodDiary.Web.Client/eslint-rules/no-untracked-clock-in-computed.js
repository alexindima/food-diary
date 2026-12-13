/* eslint-disable @typescript-eslint/explicit-function-return-type -- JavaScript rule uses the parser's AST shapes. */
import { bindingOf } from './identifier-binding.js';

function importedName(source, callee, moduleName) {
    const namespace = callee.type === 'MemberExpression' && !callee.computed;
    const identifier = namespace ? callee.object : callee;
    if (identifier.type !== 'Identifier') {
        return;
    }
    const binding = bindingOf(source, identifier);
    if (binding?.type !== 'ImportBinding' || binding.parent.source.value !== moduleName) {
        return;
    }
    if (namespace) {
        return binding.node.type === 'ImportNamespaceSpecifier' ? callee.property.name : undefined;
    }
    return binding.node.imported?.name;
}

function isAngularComputed(source, callee) {
    return importedName(source, callee, '@angular/core') === 'computed';
}

function computedCallback(source, node) {
    const callback = source
        .getAncestors(node)
        .findLast(ancestor => ['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'].includes(ancestor.type));
    const call = callback?.parent;
    return call?.type === 'CallExpression' && call.arguments[0] === callback && isAngularComputed(source, call.callee);
}

// A readonly date captured outside computed is just as stale when read through
// this.field. A signal's initial value, however, can be replaced by its owner.
function snapshotField(source, node) {
    let value = node;
    while (['MemberExpression', 'CallExpression', 'NewExpression'].includes(value.parent.type)) {
        value = value.parent;
    }
    const field = value.parent;
    if (field.type !== 'PropertyDefinition' || !field.readonly || field.static || field.computed || !field.key.name) {
        return;
    }
    if (value.type === 'CallExpression' && isSignalInitializer(source, value.callee)) {
        return;
    }
    return field;
}

function isSignalInitializer(source, callee) {
    return (
        ['model', 'input', 'signal'].includes(importedName(source, callee, '@angular/core')) ||
        importedName(source, callee, '@angular/core/rxjs-interop') === 'toSignal'
    );
}

function readsField(source, node, name) {
    if (node.type === 'MemberExpression' && !node.computed && node.object.type === 'ThisExpression' && node.property.name === name) {
        return computedCallback(source, node);
    }
    return source.visitorKeys[node.type].some(key => {
        const child = node[key];
        return Array.isArray(child) ? child.some(item => item && readsField(source, item, name)) : child && readsField(source, child, name);
    });
}

function readsSnapshot(source, node) {
    const field = snapshotField(source, node);
    return field?.parent.body.some(
        member =>
            member.type === 'PropertyDefinition' &&
            member.value?.type === 'CallExpression' &&
            isAngularComputed(source, member.value.callee) &&
            readsField(source, member.value, field.key.name),
    );
}

export default {
    meta: {
        type: 'problem',
        docs: { description: 'Read time from a signal so Angular can invalidate a computed value when time advances.' },
        schema: [],
        messages: {
            clock: 'Time passing cannot invalidate computed(). Read a clock signal or use CurrentLocalDayService.today() for a local calendar day.',
        },
    },
    create(context) {
        const source = context.sourceCode;
        function check(node, identifier) {
            if (identifier.type !== 'Identifier' || identifier.name !== 'Date' || bindingOf(source, identifier)) {
                return;
            }

            if (computedCallback(source, node) || readsSnapshot(source, node)) {
                context.report({ node, messageId: 'clock' });
            }
        }
        return {
            'NewExpression[arguments.length=0]'(node) {
                check(node, node.callee);
            },
            'CallExpression[callee.type="MemberExpression"][callee.computed=false][callee.property.name="now"]'(node) {
                check(node, node.callee.object);
            },
        };
    },
};

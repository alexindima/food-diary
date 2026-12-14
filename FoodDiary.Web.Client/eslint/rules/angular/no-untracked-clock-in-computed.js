/* eslint-disable @typescript-eslint/explicit-function-return-type -- JavaScript rule uses the parser's AST shapes. */
import { bindingOf } from '../../utils/identifier-binding.js';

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

function isPrivateHelper(owner) {
    return (
        owner?.type === 'MethodDefinition' &&
        owner.kind === 'method' &&
        owner.accessibility === 'private' &&
        !owner.computed &&
        !owner.static &&
        !owner.value.async &&
        !owner.value.generator
    );
}

// A direct call to a synchronous private method runs in the same reactive
// context. A nested callback may run later, so stop at its function boundary.
function computedRead(source, node, visited = new Set()) {
    const callback = source
        .getAncestors(node)
        .findLast(ancestor => ['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'].includes(ancestor.type));
    const owner = callback?.parent;
    if (owner?.type === 'CallExpression') {
        return owner.arguments[0] === callback && isAngularComputed(source, owner.callee);
    }
    if (!isPrivateHelper(owner) || visited.has(owner)) {
        return false;
    }
    visited.add(owner);
    return readsMember(source, owner.parent, owner, visited);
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

function readsMember(source, node, member, visited) {
    if (
        node.type === 'MemberExpression' &&
        !node.computed &&
        node.object.type === 'ThisExpression' &&
        node.property.name === member.key.name
    ) {
        const isCall = node.parent.type === 'CallExpression' && node.parent.callee === node;
        return (member.type === 'PropertyDefinition' || isCall) && computedRead(source, node, visited);
    }
    function readsChild(child) {
        return child && child.type !== 'ClassBody' && readsMember(source, child, member, visited);
    }
    return source.visitorKeys[node.type].some(key => {
        const child = node[key];
        return Array.isArray(child) ? child.some(readsChild) : readsChild(child);
    });
}

function readsSnapshot(source, node) {
    const field = snapshotField(source, node);
    return field && readsMember(source, field.parent, field, new Set());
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

            if (computedRead(source, node) || readsSnapshot(source, node)) {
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

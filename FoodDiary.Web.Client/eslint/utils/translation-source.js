/* eslint-disable @typescript-eslint/explicit-function-return-type -- JavaScript rule uses the TypeScript parser's AST shapes. */
import { bindingOf } from './identifier-binding.js';

export function imported(source, identifier, moduleName, name) {
    if (identifier?.type !== 'Identifier') {
        return false;
    }
    const binding = bindingOf(source, identifier);
    return binding?.parent?.source?.value === moduleName && binding.node.imported?.name === name;
}

export function isTranslator(source, initializer) {
    return (
        initializer?.type === 'CallExpression' &&
        imported(source, initializer.callee, '@angular/core', 'inject') &&
        imported(source, initializer.arguments[0], '@ngx-translate/core', 'TranslateService')
    );
}

export function fieldOf(source, expression) {
    if (expression?.type !== 'MemberExpression' || expression.object.type !== 'ThisExpression' || expression.computed) {
        return;
    }
    const body = source.getAncestors(expression).findLast(parent => parent.type === 'ClassBody');
    return body?.body.find(member => member.type === 'PropertyDefinition' && member.key.name === expression.property.name);
}

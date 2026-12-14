import { importedName } from './identifier-binding.js';

export function imported(source, identifier, moduleName, name) {
    return identifier?.type === 'Identifier' && importedName(source, identifier, moduleName) === name;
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

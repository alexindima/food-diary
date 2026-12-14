/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
const angularSpecificFieldCallees = new Set([
    'inject',
    'input',
    'output',
    'model',
    'viewChild',
    'viewChildren',
    'contentChild',
    'contentChildren',
]);

const unwrapExpression = expression => {
    let current = expression;

    while (
        current?.type === 'ChainExpression' ||
        current?.type === 'TSAsExpression' ||
        current?.type === 'TSTypeAssertion' ||
        current?.type === 'TSNonNullExpression'
    ) {
        current = current.expression;
    }

    return current;
};

const getAngularSpecificFieldKind = node => {
    const initializer = unwrapExpression(node.value);

    if (initializer?.type !== 'CallExpression' || initializer.callee.type !== 'Identifier') {
        return null;
    }

    return angularSpecificFieldCallees.has(initializer.callee.name) ? initializer.callee.name : null;
};

const isMethodLikeClassElement = node =>
    node.type === 'MethodDefinition' ||
    node.type === 'TSAbstractMethodDefinition' ||
    (node.type === 'PropertyDefinition' && node.value?.type === 'FunctionExpression');

const createAngularSpecificFieldsBeforeMethodsRule = context => ({
    ClassBody(node) {
        let seenMethod = false;

        for (const member of node.body) {
            if (isMethodLikeClassElement(member)) {
                seenMethod = true;
                continue;
            }

            if (!seenMethod || member.type !== 'PropertyDefinition') {
                continue;
            }

            const fieldKind = getAngularSpecificFieldKind(member);

            if (fieldKind === null) {
                continue;
            }

            context.report({
                node: member,
                messageId: 'angularFieldAfterMethod',
                data: {
                    fieldKind,
                },
            });
        }
    },
});

export default {
    meta: {
        type: 'suggestion',
        docs: {
            description: 'Require Angular-specific class fields to be declared before methods.',
        },
        messages: {
            angularFieldAfterMethod:
                'Move this `{{fieldKind}}()` field above constructors, getters, setters, and methods so Angular-specific fields stay grouped at the top of the class.',
        },
        schema: [],
    },
    create: createAngularSpecificFieldsBeforeMethodsRule,
};

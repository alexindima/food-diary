/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
import { getPropertyName } from '../../utils/property-name.js';

const angularClassDecoratorNames = new Set(['Component', 'Directive']);
const angularPublicApiInitializerNames = new Set([
    'input',
    'model',
    'output',
    'viewChild',
    'viewChildren',
    'contentChild',
    'contentChildren',
]);
const frameworkPublicMemberNames = new Set([
    'focusFirstItem',
    'focusLastItem',
    'openFilePicker',
    'registerOnChange',
    'registerOnTouched',
    'registerOnValidatorChange',
    'setDisabledState',
    'templateRef',
    'validate',
    'writeValue',
]);

const getDecoratorCallName = decorator => {
    const expression = decorator.expression;

    if (expression.type === 'CallExpression') {
        return getPropertyName(expression.callee);
    }

    return getPropertyName(expression);
};

const hasAngularClassDecorator = node =>
    (node.decorators ?? []).some(decorator => angularClassDecoratorNames.has(getDecoratorCallName(decorator)));

const getCallExpressionBaseName = node => {
    if (node.type === 'Identifier') {
        return node.name;
    }

    if (node.type === 'CallExpression') {
        return getCallExpressionBaseName(node.callee);
    }

    if (node.type === 'MemberExpression') {
        return getCallExpressionBaseName(node.object);
    }

    return null;
};

const hasAngularPublicApiInitializer = node => {
    if (node.type !== 'PropertyDefinition') {
        return false;
    }

    const baseName = node.value ? getCallExpressionBaseName(node.value) : null;
    return baseName !== null && angularPublicApiInitializerNames.has(baseName);
};

const isSignalFormControlReset = (node, classNode) =>
    node.type === 'MethodDefinition' &&
    getPropertyName(node.key) === 'reset' &&
    (classNode.implements ?? []).some(
        contract =>
            contract.expression.type === 'Identifier' && ['FormValueControl', 'FormCheckboxControl'].includes(contract.expression.name),
    );

const shouldAllowPublicAngularMember = (node, classNode) => {
    if (node.kind === 'constructor') {
        return true;
    }

    const memberName = getPropertyName(node.key);
    return hasAngularPublicApiInitializer(node) || frameworkPublicMemberNames.has(memberName) || isSignalFormControlReset(node, classNode);
};

const createPreferProtectedTemplateMembersRule = context => {
    const sourceCode = context.sourceCode;

    return {
        ClassDeclaration(node) {
            if (!hasAngularClassDecorator(node)) {
                return;
            }

            for (const member of node.body.body) {
                if (member.accessibility !== 'public' || shouldAllowPublicAngularMember(member, node)) {
                    continue;
                }

                context.report({
                    node: member.key,
                    messageId: 'preferProtected',
                    fix(fixer) {
                        const publicToken = sourceCode.getFirstToken(member, token => token.value === 'public');

                        return publicToken ? fixer.replaceText(publicToken, 'protected') : null;
                    },
                });
            }
        },
    };
};

export default {
    meta: {
        type: 'suggestion',
        fixable: 'code',
        docs: {
            description: 'Prefer protected members for Angular component and directive internals used by templates.',
        },
        messages: {
            preferProtected:
                'Angular component/directive internals should be protected or private. Keep public only for input(), output(), model(), signal queries, or framework contract methods.',
        },
        schema: [],
    },
    create: createPreferProtectedTemplateMembersRule,
};

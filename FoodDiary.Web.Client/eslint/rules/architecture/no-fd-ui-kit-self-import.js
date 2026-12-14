/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
const isFdUiKitSelfImport = source => source === 'fd-ui-kit' || source.startsWith('fd-ui-kit/');

const createNoFdUiKitSelfImportRule = context => ({
    ImportDeclaration(node) {
        const source = node.source.value;
        if (typeof source !== 'string' || !isFdUiKitSelfImport(source)) {
            return;
        }

        context.report({
            node: node.source,
            messageId: 'selfImport',
        });
    },
});

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Disallow fd-ui-kit source files from importing the package through its own public alias.',
        },
        messages: {
            selfImport: 'Use a relative import inside fd-ui-kit source files; do not import fd-ui-kit through its own package alias.',
        },
        schema: [],
    },
    create: createNoFdUiKitSelfImportRule,
};

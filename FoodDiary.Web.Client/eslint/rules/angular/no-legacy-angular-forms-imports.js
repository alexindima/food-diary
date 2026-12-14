/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
const createNoLegacyAngularFormsImportsRule = context => ({
    ImportDeclaration(node) {
        if (node.source.value !== '@angular/forms') {
            return;
        }

        context.report({
            node: node.source,
            messageId: 'legacyAngularFormsImport',
        });
    },
});

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Disallow classic Angular Forms imports after migrating the frontend to Signal Forms.',
        },
        messages: {
            legacyAngularFormsImport:
                'Do not import classic Angular Forms from `@angular/forms`. Use Signal Forms from `@angular/forms/signals` instead.',
        },
        schema: [],
    },
    create: createNoLegacyAngularFormsImportsRule,
};

/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
import { isPresentationFile } from '../../utils/presentation-file.js';
import { getPropertyName } from '../../utils/property-name.js';

const importsIdentifier = (node, name) =>
    node.specifiers.some(specifier => {
        if (specifier.type === 'ImportSpecifier') {
            return getPropertyName(specifier.imported) === name;
        }

        return specifier.type === 'ImportNamespaceSpecifier' && name === '*';
    });

const createNoHttpClientInPresentationRule = context => ({
    ImportDeclaration(node) {
        if (!isPresentationFile(context) || node.source.value !== '@angular/common/http') {
            return;
        }

        if (!importsIdentifier(node, 'HttpClient')) {
            return;
        }

        context.report({
            node: node.source,
            messageId: 'httpClientInPresentation',
        });
    },
});

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Disallow direct HttpClient usage in presentation-layer Angular files.',
        },
        messages: {
            httpClientInPresentation:
                'Presentation files should not use HttpClient directly. Move transport code to an api service or feature lib/facade and keep the component focused on presentation.',
        },
        schema: [],
    },
    create: createNoHttpClientInPresentationRule,
};

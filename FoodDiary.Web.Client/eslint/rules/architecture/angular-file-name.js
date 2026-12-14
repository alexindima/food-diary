/* eslint-disable @typescript-eslint/explicit-function-return-type -- Local JavaScript rules use the TypeScript parser supplied by ESLint. */
import { filePath } from '../../utils/angular-rule-context.js';

function fileForClass(name, role) {
    const stem = name
        .slice(0, -role.length)
        .replaceAll(/([A-Z])([A-Z][a-z])/gu, '$1-$2')
        .replaceAll(/([a-z0-9])([A-Z])/gu, '$1-$2')
        .toLowerCase();
    return `${stem}.${role.toLowerCase()}.ts`;
}

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            fileName: 'Place {{name}} in {{expected}} so its filename matches its role.',
            facadeClass: 'Declare a matching class ending in Facade in {{file}}.',
        },
    },
    create(context) {
        const file = filePath(context).split('/').at(-1);
        let hasFacade = false;
        return {
            ClassDeclaration(node) {
                const name = node.id?.name;
                const role = ['Facade', 'Service'].find(suffix => name?.endsWith(suffix));
                if (!role) {
                    return;
                }
                hasFacade ||= role === 'Facade';
                const expected = fileForClass(name, role);
                if (file !== expected) {
                    context.report({ node: node.id, messageId: 'fileName', data: { name, expected } });
                }
            },
            'Program:exit'(node) {
                if (!hasFacade && file.endsWith('.facade.ts')) {
                    context.report({ node, messageId: 'facadeClass', data: { file } });
                }
            },
        };
    },
};

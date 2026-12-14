/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
import { getLintFilename } from '../../utils/lint-filename.js';

const componentFileSuffixPattern = /\.component(?:\.spec)?\.(?:html|js|ts)$/;

const createNoComponentFileSuffixRule = context => ({
    Program(node) {
        const fileName = getLintFilename(context);

        if (!componentFileSuffixPattern.test(fileName)) {
            return;
        }

        context.report({
            node,
            messageId: 'componentFileSuffix',
        });
    },
});

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Disallow .component in Angular component sidecar file names.',
        },
        messages: {
            componentFileSuffix:
                'Use one component base file name without `.component`, for example `user-profile.ts`, `user-profile.html`, and `user-profile.scss`.',
        },
        schema: [],
    },
    create: createNoComponentFileSuffixRule,
};

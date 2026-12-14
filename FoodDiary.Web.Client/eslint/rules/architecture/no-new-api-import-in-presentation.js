/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
import { getLintFilename } from '../../utils/lint-filename.js';
import { isPresentationFile } from '../../utils/presentation-file.js';

const allowedPresentationApiImports = new Set();

const getProjectRelativeFileName = context => {
    const fileName = getLintFilename(context);
    const projectStart = fileName.search(/(?:^|\/)(?:src\/app|projects\/fooddiary-admin\/src\/app)\//);

    return projectStart === -1 ? fileName : fileName.slice(fileName[projectStart] === '/' ? projectStart + 1 : projectStart);
};

const isApiImportSource = value => typeof value === 'string' && value.includes('/api/');

const createNoNewApiImportInPresentationRule = context => ({
    ImportDeclaration(node) {
        if (!isPresentationFile(context) || node.importKind === 'type' || !isApiImportSource(node.source.value)) {
            return;
        }

        const importKey = `${getProjectRelativeFileName(context)}::${node.source.value}`;

        if (allowedPresentationApiImports.has(importKey)) {
            return;
        }

        context.report({
            node: node.source,
            messageId: 'apiImportInPresentation',
        });
    },
});

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Disallow new direct API imports in presentation-layer Angular files.',
        },
        messages: {
            apiImportInPresentation:
                'Do not add new direct API imports to presentation files. Route data and behavior through a feature lib/facade so components, dialogs, and pages stay focused on presentation.',
        },
        schema: [],
    },
    create: createNoNewApiImportInPresentationRule,
};

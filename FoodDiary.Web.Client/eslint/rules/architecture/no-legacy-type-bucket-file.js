/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
import { getLintFilename } from '../../utils/lint-filename.js';

const legacyTypeBucketFilePattern =
    /(?:^|\/)(?:src\/app\/(?:components\/(?!shared\/)|directives\/|guards\/|pipes\/|services\/|validators\/)|projects\/fooddiary-admin\/src\/app\/(?:guards\/|pages\/|services\/)).+\.(?:js|ts)$/;

const allowedLegacyTypeBucketFilePatterns = [
    /(?:^|\/)src\/app\/services\/(?:api|auth|error-handler|frontend-logger|frontend-observability|global-loading|jwt-decoder|logging-api|navigation|route-loading|seo|token-storage|unsaved-changes)\.service(?:\.spec)?\.ts$/,
    /(?:^|\/)src\/app\/services\/idle-selective-preloading\.strategy(?:\.spec)?\.ts$/,
    /(?:^|\/)src\/app\/guards\/(?:auth|dietologist|logged-in|unsaved-changes)\.guard(?:\.spec)?\.ts$/,
    /(?:^|\/)projects\/fooddiary-admin\/src\/app\/guards\/admin-auth\.guard(?:\.spec)?\.ts$/,
];

const createNoLegacyTypeBucketFileRule = context => ({
    Program(node) {
        const fileName = getLintFilename(context);

        if (!legacyTypeBucketFilePattern.test(fileName)) {
            return;
        }

        if (allowedLegacyTypeBucketFilePatterns.some(pattern => pattern.test(fileName))) {
            return;
        }

        context.report({
            node,
            messageId: 'legacyTypeBucket',
        });
    },
});

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Disallow new Angular files in legacy type bucket folders.',
        },
        messages: {
            legacyTypeBucket:
                'Place Angular code by feature area or an explicit shared/common theme instead of legacy type buckets such as services, guards, directives, pipes, validators, pages, or top-level components.',
        },
        schema: [],
    },
    create: createNoLegacyTypeBucketFileRule,
};

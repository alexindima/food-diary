import { restrictImports } from './imports.mjs';

export const uiKitImports = {
    files: ['projects/fd-ui-kit/src/lib/**/*.ts'],
    ignores: ['projects/fd-ui-kit/src/lib/**/*.spec.ts', 'projects/fd-ui-kit/src/lib/**/*.stories.ts'],
    rules: {
        'local/no-fd-ui-kit-self-import': 'error',
    },
};
export const webMcpImports = [
    {
        files: ['src/**/*.ts', 'projects/fooddiary-admin/src/**/*.ts'],
        rules: {
            ...restrictImports('webmcp-public-api', [
                'error',
                {
                    patterns: [
                        {
                            group: ['**/fd-webmcp/src/**', 'fd-webmcp/*'],
                            message: 'Import fd-webmcp through its public package entry point.',
                        },
                    ],
                },
            ]),
        },
    },
    {
        files: ['projects/fd-webmcp/src/**/*.ts'],
        rules: {
            ...restrictImports('webmcp-self-import', [
                'error',
                {
                    paths: [{ name: 'fd-webmcp', message: 'Use relative imports inside fd-webmcp.' }],
                    patterns: [{ group: ['fd-webmcp/*'], message: 'Use relative imports inside fd-webmcp.' }],
                },
            ]),
        },
    },
];

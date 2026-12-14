import { vitestFiles } from '../scopes.js';

export const testConfigs = [
    {
        files: vitestFiles,
        rules: {
            'local/no-expect-in-subscribe': 'error',
            'local/no-fixed-test-delay': 'error',
            'local/no-nullable-dom-assertion': 'error',
            'local/no-optional-dom-action-before-negative-assertion': 'error',
            'local/no-unchecked-every-assertion': 'error',
            'local/no-unsafe-wait-for': 'error',
            'sonarjs/hooks-before-test-cases': 'error',
            'sonarjs/prefer-specific-assertions': 'error',
            'sonarjs/no-incomplete-assertions': 'error',
            'sonarjs/no-trivial-assertions': 'error',
            'sonarjs/no-empty-parameterized-test-dataset': 'error',
            'sonarjs/no-duplicate-parameterized-test-case': 'error',
            'sonarjs/vitest-mock-at-module-scope': 'error',
            'sonarjs/no-skipped-tests': 'error',
        },
    },
    {
        files: ['e2e/**/*.ts'],
        rules: {
            'sonarjs/no-debug-commands-in-ui-tests': 'error',
            'sonarjs/no-networkidle-wait': 'error',
        },
    },
    {
        files: [...vitestFiles, 'e2e/**/*.spec.ts'],
        rules: {
            'local/no-duplicate-suite-title': 'error',
            'sonarjs/no-exclusive-tests': 'error',
            'sonarjs/no-duplicate-test-title': 'error',
            'sonarjs/no-empty-test-title': 'error',
            'sonarjs/async-test-assertions': 'error',
        },
    },
    {
        files: ['**/*.spec.ts', 'src/test-setup.ts', 'src/app/testing/**/*.ts'],
        rules: {
            '@typescript-eslint/no-unsafe-type-assertion': 'off',
        },
    },
];

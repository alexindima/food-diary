import parser from '@typescript-eslint/parser';
import eslintConfigPrettier from 'eslint-config-prettier';

import { boundarySettings, dependencyRules } from '../architecture/boundaries.js';
import { scriptPlugins } from '../plugins.js';
import { buildIgnores, workspaceIgnores } from '../scopes.js';
import { correctnessRules } from './correctness.js';
import { securityRecommendedRules } from './security.js';
import { unicornRules } from './unicorn.js';

export const globalIgnores = { ignores: workspaceIgnores };

export const baseConfig = {
    ignores: buildIgnores,
    files: ['**/*.js', '**/*.ts'],
    languageOptions: {
        parser,
        parserOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            ecmaFeatures: {
                jsx: false,
            },
        },
    },
    plugins: scriptPlugins,
    settings: boundarySettings,
    rules: {
        ...eslintConfigPrettier.rules,
        ...securityRecommendedRules,
        ...correctnessRules,
        ...unicornRules,
        'security/detect-object-injection': 'off',
        complexity: ['error', 10],
        'no-alert': 'error',
        'no-console': 'error',
        'no-constant-condition': ['error', { checkLoops: true }],
        'no-debugger': 'error',
        'local/no-component-file-suffix': 'error',
        'local/no-legacy-type-bucket-file': 'error',
        'local/angular-specific-fields-before-methods': 'error',
        'local/no-http-client-in-presentation': 'error',
        'local/no-new-api-import-in-presentation': 'error',
        'local/no-mojibake': 'error',
        'local/no-legacy-angular-forms-imports': 'error',
        'local/no-locally-caught-throw': 'error',
        'local/no-unconditional-smooth-scroll': 'error',
        'no-else-return': 'error',
        'no-implicit-coercion': 'error',
        'no-lonely-if': 'error',
        'no-new': 'error',
        'no-new-wrappers': 'error',
        'no-var': 'error',
        'max-depth': ['error', 4],
        'max-lines-per-function': [
            'error',
            {
                max: 80,
                skipBlankLines: true,
                skipComments: true,
            },
        ],
        'max-params': ['error', 4],
        'object-shorthand': ['error', 'always'],
        curly: ['error', 'all'],
        'no-redeclare': 'error',
        'object-curly-spacing': ['error', 'always'],
        quotes: ['error', 'single', { avoidEscape: true }],
        'keyword-spacing': ['error', { after: true }],
        'prefer-const': 'error',
        'prefer-template': 'error',
        eqeqeq: ['error', 'always'],
        'no-unreachable': 'error',
        'simple-import-sort/imports': 'error',
        'simple-import-sort/exports': 'error',
        ...dependencyRules,
        'sonarjs/no-duplicated-branches': 'error',
        'sonarjs/no-identical-functions': 'error',
        'sonarjs/no-identical-expressions': 'error',
        'sonarjs/no-nested-switch': 'error',
        'sonarjs/no-redundant-boolean': 'error',
        'sonarjs/no-small-switch': 'error',
        'sonarjs/prefer-single-boolean-return': 'error',
        '@typescript-eslint/explicit-member-accessibility': [
            'error',
            {
                accessibility: 'explicit',
            },
        ],
        '@typescript-eslint/explicit-function-return-type': [
            'error',
            {
                allowExpressions: false,
                allowTypedFunctionExpressions: true,
                allowHigherOrderFunctions: true,
                allowDirectConstAssertionInArrowFunctions: true,
            },
        ],
        'no-multiple-empty-lines': ['error', { max: 1, maxEOF: 1 }],
        'no-trailing-spaces': 'error',
        '@typescript-eslint/array-type': ['error', { default: 'array-simple' }],
        '@typescript-eslint/consistent-indexed-object-style': ['error', 'record'],
        '@typescript-eslint/consistent-type-assertions': [
            'error',
            {
                assertionStyle: 'as',
                objectLiteralTypeAssertions: 'never',
            },
        ],
        '@typescript-eslint/consistent-type-imports': [
            'error',
            {
                prefer: 'type-imports',
                fixStyle: 'inline-type-imports',
            },
        ],
        '@typescript-eslint/no-import-type-side-effects': 'error',
        '@typescript-eslint/no-explicit-any': 'error',
        '@typescript-eslint/no-require-imports': 'error',
        '@typescript-eslint/no-shadow': 'error',
        'eslint-comments/no-unlimited-disable': 'error',
        'eslint-comments/no-unused-disable': 'error',
        'eslint-comments/require-description': 'error',
        '@typescript-eslint/no-unused-vars': [
            'error',
            {
                vars: 'all',
                args: 'after-used',
                ignoreRestSiblings: true,
                argsIgnorePattern: '^_',
                varsIgnorePattern: '^_',
                caughtErrors: 'all',
                caughtErrorsIgnorePattern: '^_',
                destructuredArrayIgnorePattern: '^_',
            },
        ],
    },
};

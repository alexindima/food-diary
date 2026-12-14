import js from '@eslint/js';
import globals from 'globals';

import { correctnessRules } from './correctness.js';

export const toolingConfigs = [
    {
        files: ['**/*.{js,mjs,cjs}'],
        rules: js.configs.recommended.rules,
    },
    {
        files: ['**/*.{js,mjs}'],
        languageOptions: { globals: globals.nodeBuiltin },
    },
    {
        files: ['**/*.js'],
        // baseConfig uses @typescript-eslint/no-unused-vars for JS and TS.
        rules: { 'no-unused-vars': 'off' },
    },
    {
        files: ['**/*.cjs'],
        languageOptions: { globals: globals.node },
    },
    {
        files: ['**/*.{mjs,cjs}'],
        rules: {
            ...correctnessRules,
            'no-unused-vars': ['error', { ignoreRestSiblings: true }],
        },
    },
    {
        // These Playwright scripts also run callbacks in the page.
        files: ['scripts/*.browser.test.mjs', 'quality/modern-web-guidance/{browser,browser-platform}.mjs'],
        languageOptions: { globals: globals.browser },
    },
];

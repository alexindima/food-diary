import { correctnessRules } from './correctness.js';

export const toolingConfig = {
    files: ['**/*.{mjs,cjs}'],
    rules: {
        ...correctnessRules,
        'no-unused-vars': ['error', { ignoreRestSiblings: true }],
    },
};

export const correctnessRules = {
    'array-callback-return': 'error',
    'no-async-promise-executor': 'error',
    'no-constant-binary-expression': 'error',
    'no-dupe-else-if': 'error',
    'no-duplicate-case': 'error',
    'no-self-compare': 'error',
    'no-unsafe-finally': 'error',
    'no-unsafe-optional-chaining': 'error',
    'no-useless-assignment': 'error',
};

export const typeScriptCorrectnessRules = {
    'for-direction': 'error',
    'no-invalid-regexp': 'error',
    'no-loss-of-precision': 'error',
    'no-misleading-character-class': 'error',
    'no-self-assign': 'error',
    'no-sparse-arrays': 'error',
    'no-template-curly-in-string': 'error',
    'no-unassigned-vars': 'error',
    'no-unmodified-loop-condition': 'error',
    'no-unsafe-optional-chaining': ['error', { disallowArithmeticOperators: true }],
    'no-useless-backreference': 'error',
    'unicorn/no-invalid-dom-token': 'error',
    'unicorn/no-prevent-default-in-passive-listener': 'error',
};

import templateParser from '@angular-eslint/template-parser';

import { templatePlugins } from '../plugins.js';
import { accessibilityRules } from './accessibility.js';
import { designSystemRules } from './design-system.js';

export const templateConfig = {
    files: ['**/*.html'],
    languageOptions: {
        parser: templateParser,
    },
    plugins: templatePlugins,
    rules: {
        ...accessibilityRules,
        '@angular-eslint/template/eqeqeq': 'error',
        '@angular-eslint/template/banana-in-box': 'error',
        '@angular-eslint/template/button-has-type': 'error',
        '@angular-eslint/template/conditional-complexity': ['error', { maxComplexity: 3 }],
        '@angular-eslint/template/cyclomatic-complexity': ['error', { maxComplexity: 5 }],
        '@angular-eslint/template/mouse-events-have-key-events': 'error',
        '@angular-eslint/template/no-any': 'error',
        // The syntax-only rule also bans signal reads. Resolve the called declaration instead.
        '@angular-eslint/template/no-call-expression': 'off',
        'local/no-index-track-for-editable-rows': 'error',
        'local/no-template-method-call': 'error',
        '@angular-eslint/template/no-distracting-elements': 'error',
        '@angular-eslint/template/no-duplicate-attributes': 'error',
        '@angular-eslint/template/no-nested-tags': 'error',
        '@angular-eslint/template/no-empty-control-flow': 'error',
        '@angular-eslint/template/no-inline-styles': [
            'error',
            {
                allowBindToStyle: true,
                allowNgStyle: false,
            },
        ],
        '@angular-eslint/template/no-interpolation-in-attributes': 'error',
        '@angular-eslint/template/no-negated-async': 'error',
        '@angular-eslint/template/no-non-null-assertion': 'error',
        '@angular-eslint/template/no-multi-token-class-key': 'error',
        '@angular-eslint/template/no-outerhtml': 'error',
        '@angular-eslint/template/prefer-at-else': 'error',
        '@angular-eslint/template/prefer-at-empty': 'error',
        '@angular-eslint/template/prefer-built-in-pipes': 'error',
        '@angular-eslint/template/prefer-class-binding': 'error',
        '@angular-eslint/template/prefer-style-binding': 'error',
        '@angular-eslint/template/require-switch-default': 'error',
        '@angular-eslint/template/prefer-contextual-for-variables': 'error',
        '@angular-eslint/template/prefer-control-flow': 'error',
        '@angular-eslint/template/prefer-ngsrc': 'off',
        '@angular-eslint/template/prefer-self-closing-tags': 'error',
        '@angular-eslint/template/prefer-static-string-properties': 'error',
        '@angular-eslint/template/prefer-template-literal': 'error',
        '@angular-eslint/template/table-scope': 'error',
        '@angular-eslint/template/use-track-by-function': 'error',
        '@angular-eslint/template/attributes-order': [
            'error',
            {
                alphabetical: false,
                order: [
                    'STRUCTURAL_DIRECTIVE',
                    'TEMPLATE_REFERENCE',
                    'ATTRIBUTE_BINDING',
                    'INPUT_BINDING',
                    'TWO_WAY_BINDING',
                    'OUTPUT_BINDING',
                ],
            },
        ],
        ...designSystemRules,
        'local/action-oriented-event-handlers': 'error',
        'local/no-component-file-suffix': 'error',
        'local/no-mojibake': 'error',
        'local/no-label-wrapped-control': 'error',
        'local/form-requires-form-root': 'error',
    },
};

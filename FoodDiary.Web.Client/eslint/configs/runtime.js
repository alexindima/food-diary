import { runtimeFiles, runtimeIgnores } from '../scopes.js';
import { translatedStateRules } from './localization.js';
import { runtimeObservableRules } from './rxjs.js';
import { restrictedGlobals } from './security.js';

export const runtimeConfig = {
    files: runtimeFiles,
    ignores: runtimeIgnores,
    rules: {
        'no-restricted-globals': restrictedGlobals,
        ...translatedStateRules,
        'local/no-unowned-dialog-result': 'error',
        'local/no-untracked-clock-in-computed': 'error',
        'local/readonly-signal-alias': 'error',
        '@angular-eslint/prefer-service-decorator': 'error',
        'unicorn/no-boolean-sort-comparator': 'error',
        'unicorn/no-impossible-length-comparison': 'error',
        'unicorn/no-invalid-intl-options': 'error',
        'unicorn/no-mismatched-map-key': 'error',
        'unicorn/no-late-event-control': 'error',
        'unicorn/no-late-current-target-access': 'error',
        'unicorn/no-unused-builtin-method-return': 'error',
        'unicorn/no-unsafe-promise-all-settled-values': 'error',
        'unicorn/no-duplicate-set-values': 'error',
        'unicorn/no-duplicate-loops': 'error',
        '@angular-eslint/directive-selector': ['error', { type: 'attribute', prefix: 'fd', style: 'camelCase' }],
        'no-empty': 'error',
        'no-fallthrough': 'error',
        'no-promise-executor-return': 'error',
        'no-useless-return': 'error',
        '@typescript-eslint/no-unused-expressions': 'error',
        '@typescript-eslint/no-unnecessary-type-conversion': 'error',
        '@typescript-eslint/no-unused-private-class-members': 'error',
        '@typescript-eslint/no-unsafe-declaration-merging': 'error',
        '@angular-eslint/use-pipe-transform-interface': 'error',
        ...runtimeObservableRules,
    },
};

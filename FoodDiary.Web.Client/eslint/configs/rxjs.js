export const observableRules = {
    'local/no-nested-subscribe': 'error',
    'rxjs-x/no-async-subscribe': 'error',
    'rxjs-x/no-exposed-subjects': 'error',
    'rxjs-x/no-ignored-replay-buffer': 'error',
    'rxjs-x/no-unsafe-subject-next': 'error',
    'rxjs-x/no-implicit-any-catch': ['error', { allowExplicitAny: false }],
    'rxjs-x/no-nested-subscribe': 'error',
    'rxjs-x/no-subscribe-in-pipe': 'error',
    'rxjs-x/no-unsafe-switchmap': 'error',
};

export const runtimeObservableRules = {
    'rxjs-x/no-ignored-notifier': 'error',
    'rxjs-x/no-ignored-takewhile-value': 'error',
    'rxjs-x/no-redundant-notify': 'error',
    'rxjs-x/no-subject-unsubscribe': 'error',
    'rxjs-x/throw-error': 'error',
    'rxjs-x/no-sharereplay-before-takeuntil': [
        'error',
        {
            takeUntilAlias: ['takeUntilDestroyed'],
        },
    ],
    'rxjs-x/no-unsafe-takeuntil': [
        'error',
        {
            alias: ['takeUntilDestroyed'],
        },
    ],
};

export const angularObservableRules = { 'rxjs-x/no-floating-observables': 'error', 'rxjs-x/no-misused-observables': 'error' };

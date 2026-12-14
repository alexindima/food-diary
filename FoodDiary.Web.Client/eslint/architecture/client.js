import { clientFiles } from '../scopes.js';
import { restrictImports } from './imports.mjs';

export const clientImports = [
    {
        files: ['src/app/services/**/*.ts'],
        ignores: ['src/app/services/**/*.spec.ts'],
        rules: {
            ...restrictImports('core-services', [
                'error',
                {
                    patterns: [
                        {
                            group: ['../features/**', 'src/app/features/**'],
                            message:
                                'Core app services must not depend on feature code. Publish shared events or use shared abstractions instead.',
                        },
                    ],
                },
            ]),
        },
    },
    {
        files: ['src/app/shared/models/**/*.ts'],
        rules: {
            ...restrictImports('shared-models', [
                'error',
                {
                    patterns: [
                        {
                            group: [
                                '../api/**',
                                '../../components/shared/**',
                                '../../features/**',
                                'src/app/components/shared/**',
                                'src/app/features/**',
                            ],
                            message: 'shared/models must stay pure and must not depend on API, UI, or feature-local code.',
                        },
                    ],
                },
            ]),
        },
    },
    {
        files: ['src/app/shared/api/**/*.ts'],
        rules: {
            ...restrictImports('shared-api', [
                'error',
                {
                    patterns: [
                        {
                            group: [
                                '../../components/shared/**',
                                '../../features/**',
                                'src/app/components/shared/**',
                                'src/app/features/**',
                            ],
                            message: 'shared/api must not depend on UI or feature-local code.',
                        },
                    ],
                },
            ]),
        },
    },
    {
        files: ['src/app/shared/{auth,bootstrap,forms,i18n,notifications,platform,theme,ui}/**/*.ts'],
        ignores: ['src/app/shared/**/*.spec.ts'],
        rules: {
            ...restrictImports('shared-themes', [
                'error',
                {
                    patterns: [
                        {
                            group: ['../../features/**', '../../../features/**', '../../../../features/**', 'src/app/features/**'],
                            message: 'Shared common-theme code must stay feature-agnostic.',
                        },
                    ],
                },
            ]),
        },
    },
    {
        files: ['src/app/components/shared/**/*.ts'],
        rules: {
            ...restrictImports('shared-ui', [
                'error',
                {
                    patterns: [
                        {
                            group: ['../../features/**', '../../../features/**', '../../../../features/**', 'src/app/features/**'],
                            message: 'components/shared should stay feature-agnostic shared UI.',
                        },
                    ],
                },
            ]),
        },
    },
    {
        files: ['src/app/features/**/*.ts'],
        ignores: ['src/app/features/**/*.routes.ts'],
        rules: {
            ...restrictImports('feature-routes', [
                'error',
                {
                    patterns: [
                        {
                            group: ['../**/*.routes', '../../**/*.routes', '../../../**/*.routes', '../../../../**/*.routes'],
                            message: 'Feature code should depend on feature-local API/models/components, not on route configuration files.',
                        },
                        {
                            group: [
                                'src/app/features/*',
                                '../features/*',
                                '../../features/*',
                                '../../../features/*',
                                '../../../../features/*',
                            ],
                            message:
                                'Import a concrete feature layer such as models, api, components, dialogs, lib, or pages instead of a feature root.',
                        },
                    ],
                },
            ]),
        },
    },
    {
        files: ['src/app/features/**/*.ts'],
        ignores: ['src/app/features/**/*.routes.ts', 'src/app/features/public/**/*.ts', 'src/app/features/**/*.spec.ts'],
        rules: {
            ...restrictImports('feature-pages', [
                'error',
                {
                    patterns: [
                        {
                            group: ['../../*/pages/**', '../../../*/pages/**', '../../../../*/pages/**'],
                            message: 'Import feature-local models/api/components instead of another feature page.',
                        },
                    ],
                },
            ]),
        },
    },
    {
        files: ['src/app/features/**/dialogs/**/*.ts'],
        ignores: ['**/*.spec.ts'],
        rules: {
            ...restrictImports('feature-dialog-api', [
                'error',
                {
                    patterns: [
                        {
                            regex: '^\\.\\./(?:\\.\\./){1,4}(?!shared/)[^/]+/api/',
                            message:
                                'Feature dialogs should use shared APIs or same-feature APIs, not reach into another feature API directly.',
                        },
                    ],
                },
            ]),
        },
    },
    {
        files: ['src/app/features/**/components/**/*.ts'],
        ignores: ['**/*.spec.ts'],
        rules: {
            ...restrictImports('feature-component-api', [
                'error',
                {
                    patterns: [
                        {
                            regex: '^\\.\\./(?:\\.\\./){1,4}(?!shared/)[^/]+/api/',
                            message:
                                'Feature components should use shared APIs or same-feature APIs, not reach into another feature API directly.',
                        },
                    ],
                },
            ]),
        },
    },
    {
        files: ['src/app/features/**/lib/**/*.ts', 'src/app/features/**/resolvers/**/*.ts'],
        ignores: ['**/*.spec.ts'],
        rules: {
            ...restrictImports('feature-lib-api', [
                'error',
                {
                    patterns: [
                        {
                            regex: '^\\.\\./(?:\\.\\./){1,4}(?!shared/)[^/]+/api/',
                            message: 'Feature lib and resolver code should stay within shared APIs or same-feature APIs.',
                        },
                    ],
                },
            ]),
        },
    },
    {
        files: [clientFiles],
        ignores: [
            'src/app/app.routes.ts',
            'src/app/features/**/*.routes.ts',
            'src/app/shared/platform/viewport.service.ts',
            'src/app/**/*.spec.ts',
        ],
        rules: {
            ...restrictImports('app-ui-and-guards', [
                'error',
                {
                    paths: [
                        {
                            name: '@angular/material',
                            message: 'Import UI primitives from fd-ui-kit instead of Angular Material directly.',
                        },
                    ],
                    patterns: [
                        {
                            group: ['@angular/material/**'],
                            message: 'Import UI primitives from fd-ui-kit instead of Angular Material directly.',
                        },
                        {
                            group: ['@angular/cdk/dialog', '@angular/cdk/overlay', '@angular/cdk/portal'],
                            message: 'Use fd-ui-kit dialog/menu/date primitives instead of low-level CDK overlay APIs in app code.',
                        },
                        {
                            group: ['@angular/cdk/layout'],
                            message: 'Use ViewportService instead of injecting BreakpointObserver directly in feature/app code.',
                        },
                        {
                            group: ['projects/fd-ui-kit/src/lib/**', 'fd-ui-kit/src/lib/**'],
                            message: 'Import from the public fd-ui-kit barrel instead of deep-linking into UI-kit internals.',
                        },
                        {
                            group: ['../guards/**', '../../guards/**', '../../../guards/**', 'src/app/guards/**'],
                            message:
                                'Guards belong to the routing layer and should only be imported from app.routes.ts or feature *.routes.ts files.',
                        },
                    ],
                },
            ]),
        },
    },
];

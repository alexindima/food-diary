import { adminFiles, appFiles, clientFiles } from '../scopes.js';

const appBoundaryElements = [
    { type: 'app-shared-models', pattern: 'src/app/shared/models' },
    { type: 'app-shared-api', pattern: 'src/app/shared/api' },
    { type: 'app-shared-auth', pattern: 'src/app/shared/auth' },
    { type: 'app-shared-bootstrap', pattern: 'src/app/shared/bootstrap' },
    { type: 'app-shared-lib', pattern: 'src/app/shared/lib' },
    { type: 'app-shared-dialogs', pattern: 'src/app/shared/dialogs' },
    { type: 'app-shared-forms', pattern: 'src/app/shared/forms' },
    { type: 'app-shared-i18n', pattern: 'src/app/shared/i18n' },
    { type: 'app-shared-notifications', pattern: 'src/app/shared/notifications' },
    { type: 'app-shared-platform', pattern: 'src/app/shared/platform' },
    { type: 'app-shared-theme', pattern: 'src/app/shared/theme' },
    { type: 'app-shared-ui-code', pattern: 'src/app/shared/ui' },
    { type: 'app-shared-ui', pattern: 'src/app/components/shared' },
    { type: 'app-services', pattern: 'src/app/services' },
    { type: 'app-feature-contracts', pattern: 'src/app/features/(*)/contracts', capture: ['feature'] },
    { type: 'app-feature-api', pattern: 'src/app/features/(*)/api', capture: ['feature'] },
    { type: 'app-feature-models', pattern: 'src/app/features/(*)/models', capture: ['feature'] },
    { type: 'app-feature-components', pattern: 'src/app/features/(*)/components', capture: ['feature'] },
    { type: 'app-feature-dialogs', pattern: 'src/app/features/(*)/dialogs', capture: ['feature'] },
    { type: 'app-feature-lib', pattern: 'src/app/features/(*)/lib', capture: ['feature'] },
    { type: 'app-feature-resolvers', pattern: 'src/app/features/(*)/resolvers', capture: ['feature'] },
    { type: 'app-feature-pages', pattern: 'src/app/features/(*)/pages', capture: ['feature'] },
    { type: 'app-feature-other', pattern: 'src/app/features/(*)', capture: ['feature'] },
    { type: 'admin-feature-api', pattern: 'projects/fooddiary-admin/src/app/features/(*)/api', capture: ['feature'] },
    { type: 'admin-feature-contracts', pattern: 'projects/fooddiary-admin/src/app/features/(*)/contracts', capture: ['feature'] },
    {
        type: 'admin-feature-components',
        pattern: 'projects/fooddiary-admin/src/app/features/(*)/components',
        capture: ['feature'],
    },
    {
        type: 'admin-feature-dialogs',
        pattern: 'projects/fooddiary-admin/src/app/features/(*)/dialogs',
        capture: ['feature'],
    },
    { type: 'admin-feature-pages', pattern: 'projects/fooddiary-admin/src/app/features/(*)/pages', capture: ['feature'] },
    { type: 'admin-feature-models', pattern: 'projects/fooddiary-admin/src/app/features/(*)/models', capture: ['feature'] },
    { type: 'admin-feature-lib', pattern: 'projects/fooddiary-admin/src/app/features/(*)/lib', capture: ['feature'] },
    { type: 'admin-feature-other', pattern: 'projects/fooddiary-admin/src/app/features/(*)', capture: ['feature'] },
    { type: 'ui-kit', pattern: 'projects/fd-ui-kit/src' },
    { type: 'tour', pattern: 'projects/fd-tour/src' },
    { type: 'webmcp', pattern: 'projects/fd-webmcp/src' },
    { type: 'app-shared', pattern: 'src/app/shared' },
    { type: 'app-core', pattern: 'src/app' },
    { type: 'admin-core', pattern: 'projects/fooddiary-admin/src/app' },
];

export const boundarySettings = {
    'import/resolver': { typescript: { project: ['tsconfig.json', 'projects/fooddiary-admin/tsconfig.app.json'] } },
    'boundaries/include': [
        clientFiles,
        adminFiles,
        'projects/fd-webmcp/src/**/*.ts',
        'projects/fd-tour/src/**/*.ts',
        'projects/fd-ui-kit/src/**/*.ts',
    ],
    'boundaries/ignore': ['**/*.spec.ts'],
    'boundaries/elements': appBoundaryElements,
};

export const dependencyRules = {
    'boundaries/dependencies': [
        'error',
        {
            default: 'allow',
            policies: [
                {
                    from: { element: { type: 'webmcp' } },
                    disallow: { to: { element: { type: ['app-*', 'admin-*', 'ui-kit', 'tour'] } } },
                    message: 'fd-webmcp must remain independent of application features and UI libraries.',
                },
                {
                    from: { element: { type: 'app-shared-models' } },
                    disallow: {
                        to: {
                            element: {
                                type: ['app-shared-api', 'app-shared-dialogs', 'app-shared-ui', 'app-feature-*'],
                            },
                        },
                    },
                    message: 'shared/models must stay pure and must not depend on API, UI, or feature code.',
                },
                {
                    from: { element: { type: ['app-shared-api', 'app-shared-lib'] } },
                    disallow: {
                        to: {
                            element: { type: ['app-shared-dialogs', 'app-shared-ui', 'app-feature-*'] },
                        },
                    },
                    message: 'Shared API and helpers must not depend on UI or feature code.',
                },
                {
                    from: { element: { type: 'app-shared-ui' } },
                    disallow: {
                        to: {
                            element: { type: 'app-feature-*' },
                        },
                    },
                    message: 'shared UI must stay feature-agnostic.',
                },
                {
                    from: { element: { type: 'app-feature-*' } },
                    disallow: {
                        to: {
                            element: {
                                type: [
                                    'app-feature-api',
                                    'app-feature-models',
                                    'app-feature-components',
                                    'app-feature-dialogs',
                                    'app-feature-lib',
                                    'app-feature-pages',
                                    'app-feature-resolvers',
                                    'app-feature-other',
                                ],
                                captured: {
                                    feature: '!({{ from.element.captured.feature }})',
                                },
                            },
                        },
                    },
                    message: 'Use a pure shared model or an explicit feature contract instead of importing another feature implementation.',
                },
                {
                    from: { element: { type: 'app-feature-contracts' } },
                    disallow: { to: { element: { type: ['app-feature-api', 'app-feature-pages'] } } },
                    message:
                        'Public contracts must not expose API clients or route pages. Publish a narrow capability or a reusable UI surface.',
                },
                {
                    from: { element: { type: 'admin-feature-contracts' } },
                    disallow: { to: { element: { type: ['admin-feature-api', 'admin-feature-pages'] } } },
                    message: 'Admin public contracts must not expose API clients or route pages.',
                },
                {
                    from: { element: { type: 'app-feature-models' } },
                    disallow: {
                        to: {
                            element: {
                                type: [
                                    'app-feature-api',
                                    'app-feature-components',
                                    'app-feature-dialogs',
                                    'app-feature-lib',
                                    'app-feature-pages',
                                ],
                            },
                        },
                    },
                    message: 'Feature models must stay data-only and must not depend on API, UI, lib, or pages.',
                },
                {
                    from: { element: { type: 'app-feature-api' } },
                    disallow: {
                        to: {
                            element: { type: ['app-feature-components', 'app-feature-dialogs', 'app-feature-pages'] },
                        },
                    },
                    message: 'Feature API code must not depend on feature UI or pages.',
                },
                {
                    from: {
                        element: {
                            type: [
                                'app-feature-api',
                                'app-feature-models',
                                'app-feature-components',
                                'app-feature-dialogs',
                                'app-feature-lib',
                                'app-feature-resolvers',
                            ],
                        },
                    },
                    disallow: {
                        to: {
                            element: { type: 'app-feature-pages' },
                        },
                    },
                    message: 'Feature implementation must not depend on route-level pages. Compose pages from lower layers instead.',
                },
                {
                    from: {
                        element: {
                            type: ['app-feature-components', 'app-feature-dialogs', 'app-feature-lib', 'app-feature-resolvers'],
                        },
                    },
                    disallow: {
                        to: {
                            element: {
                                type: 'app-feature-api',
                                captured: {
                                    feature: '!({{ from.element.captured.feature }})',
                                },
                            },
                        },
                    },
                    message: 'Feature internals must use their own feature API or shared APIs, not another feature API.',
                },
                {
                    from: { element: { type: 'app-feature-*' } },
                    disallow: {
                        to: {
                            element: {
                                type: 'app-feature-pages',
                                captured: {
                                    feature: '!({{ from.element.captured.feature }})',
                                },
                            },
                        },
                    },
                    message: 'Feature code must not import pages from another feature.',
                },
                {
                    from: {
                        element: { type: ['admin-feature-components', 'admin-feature-dialogs', 'admin-feature-pages'] },
                    },
                    disallow: {
                        to: {
                            element: {
                                type: 'admin-feature-api',
                                captured: {
                                    feature: '!({{ from.element.captured.feature }})',
                                },
                            },
                        },
                    },
                    message: 'Admin feature code must use its own feature API, not another admin feature API.',
                },
                {
                    from: { element: { type: 'admin-feature-*' } },
                    disallow: {
                        to: {
                            element: {
                                type: [
                                    'admin-feature-api',
                                    'admin-feature-models',
                                    'admin-feature-components',
                                    'admin-feature-dialogs',
                                    'admin-feature-lib',
                                    'admin-feature-pages',
                                    'admin-feature-other',
                                ],
                                captured: {
                                    feature: '!({{ from.element.captured.feature }})',
                                },
                            },
                        },
                    },
                    message:
                        'Admin feature code must not import another admin feature directly. Move the contract to shared or compose the features at the routing boundary.',
                },
                {
                    from: { element: { type: 'admin-feature-*' } },
                    disallow: {
                        to: {
                            element: {
                                type: 'admin-feature-pages',
                                captured: {
                                    feature: '!({{ from.element.captured.feature }})',
                                },
                            },
                        },
                    },
                    message: 'Admin feature code must not import pages from another admin feature.',
                },
            ],
        },
    ],
};

export const appBoundaries = {
    files: appFiles,
    rules: {
        'boundaries/no-unknown-dependencies': 'error',
        'boundaries/no-unknown-files': 'error',
    },
};

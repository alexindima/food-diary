import type { Routes } from '@angular/router';

export const routes: Routes = [
    {
        path: 'sign-in',
        loadComponent: async () => import('./features/admin-auth/pages/admin-sign-in').then(m => m.AdminSignInComponent),
    },
    {
        path: 'meal-plans',
        loadChildren: async () => import('./features/admin-meal-plans/admin-meal-plans.routes').then(module => module.adminMealPlansRoutes),
    },
    {
        path: 'catalog',
        loadChildren: async () => import('./features/admin-catalog/admin-catalog.routes').then(module => module.adminCatalogRoutes),
    },
    {
        path: 'analytics/retention',
        loadChildren: async () => import('./features/admin-retention/admin-retention.routes').then(module => module.adminRetentionRoutes),
    },
    {
        path: 'audit',
        loadChildren: async () => import('./features/admin-audit/admin-audit.routes').then(module => module.adminAuditRoutes),
    },
    {
        path: 'bugs',
        loadChildren: async () => import('./features/admin-bugs/admin-bugs.routes').then(module => module.adminBugsRoutes),
    },
    {
        path: '',
        loadChildren: async () => import('./features/admin-dashboard/admin-dashboard.routes').then(m => m.adminDashboardRoutes),
    },
    {
        path: 'users',
        loadChildren: async () => import('./features/admin-users/admin-users.routes').then(m => m.adminUsersRoutes),
    },
    {
        path: 'features',
        loadChildren: async () => import('./features/admin-features/admin-features.routes').then(m => m.adminFeaturesRoutes),
    },
    {
        path: 'ai-usage',
        loadChildren: async () => import('./features/admin-ai-usage/admin-ai-usage.routes').then(m => m.adminAiUsageRoutes),
    },
    {
        path: 'acquisition',
        loadChildren: async () => import('./features/admin-acquisition/admin-acquisition.routes').then(m => m.adminAcquisitionRoutes),
    },
    {
        path: 'ai-prompts',
        loadChildren: async () => import('./features/admin-ai-prompts/admin-ai-prompts.routes').then(module => module.adminAiPromptsRoutes),
    },
    {
        path: 'billing',
        loadChildren: async () => import('./features/admin-billing/admin-billing.routes').then(m => m.adminBillingRoutes),
    },
    {
        path: 'email-templates',
        loadChildren: async () =>
            import('./features/admin-email-templates/admin-email-templates.routes').then(m => m.adminEmailTemplatesRoutes),
    },
    {
        path: 'outgoing-emails',
        loadChildren: async () =>
            import('./features/admin-outgoing-emails/admin-outgoing-emails.routes').then(m => m.adminOutgoingEmailsRoutes),
    },
    {
        path: 'mail-inbox',
        loadChildren: async () => import('./features/admin-mail-inbox/admin-mail-inbox.routes').then(m => m.adminMailInboxRoutes),
    },
    {
        path: 'feedback',
        loadChildren: async () => import('./features/admin-mail-inbox/admin-mail-inbox.routes').then(m => m.adminFeedbackRoutes),
    },
    {
        path: 'mail-dmarc',
        loadChildren: async () => import('./features/admin-mail-inbox/admin-mail-inbox.routes').then(m => m.adminDmarcRoutes),
    },
    {
        path: 'daily-advices',
        loadChildren: async () => import('./features/admin-daily-advices/admin-daily-advices.routes').then(m => m.adminDailyAdvicesRoutes),
    },
    {
        path: 'lessons',
        loadChildren: async () => import('./features/admin-lessons/admin-lessons.routes').then(m => m.adminLessonsRoutes),
    },
    {
        path: 'achievements',
        loadChildren: async () => import('./features/admin-achievements/admin-achievements.routes').then(m => m.adminAchievementsRoutes),
    },
    {
        path: 'moderation',
        loadChildren: async () => import('./features/admin-moderation/admin-moderation.routes').then(m => m.adminModerationRoutes),
    },
    {
        path: 'unauthorized',
        loadComponent: async () => import('./features/admin-public/pages/unauthorized').then(m => m.UnauthorizedComponent),
    },
    {
        path: '**',
        redirectTo: '',
    },
];

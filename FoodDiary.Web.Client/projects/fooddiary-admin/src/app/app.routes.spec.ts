import type { Route, Routes } from '@angular/router';
import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../src/testing/required-item';
import { routes } from './app.routes';
import { adminAchievementsRoutes } from './features/admin-achievements/admin-achievements.routes';
import { adminAcquisitionRoutes } from './features/admin-acquisition/admin-acquisition.routes';
import { adminAiPromptsRoutes } from './features/admin-ai-prompts/admin-ai-prompts.routes';
import { adminAiUsageRoutes } from './features/admin-ai-usage/admin-ai-usage.routes';
import { adminAuditRoutes } from './features/admin-audit/admin-audit.routes';
import { adminBillingRoutes } from './features/admin-billing/admin-billing.routes';
import { adminBugsRoutes } from './features/admin-bugs/admin-bugs.routes';
import { adminCatalogRoutes } from './features/admin-catalog/admin-catalog.routes';
import { adminDailyAdvicesRoutes } from './features/admin-daily-advices/admin-daily-advices.routes';
import { adminDashboardRoutes } from './features/admin-dashboard/admin-dashboard.routes';
import { adminEmailTemplatesRoutes } from './features/admin-email-templates/admin-email-templates.routes';
import { adminFeaturesRoutes } from './features/admin-features/admin-features.routes';
import { AdminFeaturesComponent } from './features/admin-features/pages/admin-features';
import { adminLessonsRoutes } from './features/admin-lessons/admin-lessons.routes';
import { adminDmarcRoutes, adminFeedbackRoutes, adminMailInboxRoutes } from './features/admin-mail-inbox/admin-mail-inbox.routes';
import { adminMealPlansRoutes } from './features/admin-meal-plans/admin-meal-plans.routes';
import { adminModerationRoutes } from './features/admin-moderation/admin-moderation.routes';
import { adminOutgoingEmailsRoutes } from './features/admin-outgoing-emails/admin-outgoing-emails.routes';
import { adminRetentionRoutes } from './features/admin-retention/admin-retention.routes';
import { adminUsersRoutes } from './features/admin-users/admin-users.routes';
import { adminAuthGuard } from './guards/admin-auth.guard';

const protectedFeatureRoutes: Routes[] = [
    adminMealPlansRoutes,
    adminCatalogRoutes,
    adminRetentionRoutes,
    adminAuditRoutes,
    adminBugsRoutes,
    adminDashboardRoutes,
    adminUsersRoutes,
    adminFeaturesRoutes,
    adminAiUsageRoutes,
    adminAcquisitionRoutes,
    adminAiPromptsRoutes,
    adminBillingRoutes,
    adminEmailTemplatesRoutes,
    adminOutgoingEmailsRoutes,
    adminMailInboxRoutes,
    adminFeedbackRoutes,
    adminDmarcRoutes,
    adminDailyAdvicesRoutes,
    adminLessonsRoutes,
    adminAchievementsRoutes,
    adminModerationRoutes,
];
const publicPages = ['sign-in', 'unauthorized'];
const featureBoundaries = routes.filter(route => route.path !== '**' && !publicPages.includes(route.path ?? ''));

describe('admin routes', () => {
    it('loads every feature boundary lazily', () => {
        expect(featureBoundaries).toHaveLength(protectedFeatureRoutes.length);
        for (const route of featureBoundaries) {
            expect(route.loadChildren).toBeTypeOf('function');
            expect(route.children).toBeUndefined();
            expect(route.component).toBeUndefined();
        }
    });

    it('loads every feature page lazily and protects it with the admin guard', () => {
        for (const featureRoutes of protectedFeatureRoutes) {
            for (const route of featureRoutes) {
                expect(route.loadComponent).toBeTypeOf('function');
                expect(route.component).toBeUndefined();
                expect(route.canActivate).toContain(adminAuthGuard);
            }
        }
    });

    it('resolves every lazy feature route definition', async () => {
        const lazyBoundaries = featureBoundaries.filter(
            (route): route is Route & { loadChildren: NonNullable<Route['loadChildren']> } => route.loadChildren !== undefined,
        );

        const loadedRoutes = await Promise.all(lazyBoundaries.map(async route => route.loadChildren()));

        expect(loadedRoutes).toEqual(protectedFeatureRoutes);
    });

    it('opens the feature registry at the default child of /features', async () => {
        const boundary = routes.find(route => route.path === 'features');
        expect(await boundary?.loadChildren?.()).toBe(adminFeaturesRoutes);
        const index = requiredItem(adminFeaturesRoutes, 0);
        expect(index.path).toBe('');
        expect(await index.loadComponent?.()).toBe(AdminFeaturesComponent);
    });

    it.each(publicPages)('keeps the public %s page lazy and before the wildcard', page => {
        const pageIndex = routes.findIndex(route => route.path === page);
        const wildcardIndex = routes.findIndex(route => route.path === '**');
        const publicRoute = requiredItem(routes, pageIndex);

        expect(publicRoute.loadComponent).toBeTypeOf('function');
        expect(publicRoute.component).toBeUndefined();
        expect(publicRoute.canActivate).toBeUndefined();
        expect(pageIndex).toBeLessThan(wildcardIndex);
    });
});

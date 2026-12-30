import type { Type } from '@angular/core';
import type { Route, Routes } from '@angular/router';

import { PUBLIC_SEO_LANDING_ROUTES, type PublicSeoLandingRouteConfig } from './config/public-seo-landing-routes.config';
import {
    localizedPublicPath,
    PUBLIC_INFORMATION_PAGES,
    type PublicSiteLocale,
    REFUND_POLICY_PATH,
    TERMS_OF_SERVICE_PATH,
} from './config/public-site-paths';
import { requireSessionForGuardedRoutes } from './config/session-route-policy';
import { authRoutes } from './features/auth/auth.routes';
import { ASSISTANT_FEATURE } from './features/nutrition-assistant/contracts/assistant-availability';
import { authGuard } from './guards/auth.guard';
import { dietologistGuard } from './guards/dietologist.guard';
import { loggedInGuard } from './guards/logged-in.guard';
import { featureGuard } from './shared/auth/feature.guard';
import { publicSiteLocaleGuard } from './shared/i18n/public-site-locale.guard';
import { mobileShellStartGuard } from './shared/platform/mobile-shell-start.guard';
import { healthConsentGuard } from './shared/privacy/health-consent.guard';

const healthRouteGuards = [authGuard, healthConsentGuard];

function privatePageSeo(titleKey: string): { titleKey: string; descriptionKey: string; noIndex: true } {
    return { titleKey, descriptionKey: `${titleKey}_DESCRIPTION`, noIndex: true };
}

const publicSeoLanding = (
    { path, titleKey, descriptionKey, baseKey, featureKeys, stepKeys, faqKeys, relatedPaths }: PublicSeoLandingRouteConfig,
    locale: PublicSiteLocale,
): Route => ({
    path: localizedPublicPath(`/${path}`, locale).slice(1),
    canActivate: [publicSiteLocaleGuard],
    loadComponent: async (): Promise<Type<unknown>> =>
        path === 'meal-planner'
            ? import('./features/public/pages/seo-landing/meal-planner/meal-planner-page').then(m => m.MealPlannerPageComponent)
            : import('./features/public/pages/seo-landing/seo-landing-page/seo-landing-page').then(m => m.SeoLandingPageComponent),
    data: {
        shell: 'public',
        seo: {
            titleKey,
            descriptionKey,
            structuredDataBaseKey: baseKey,
            structuredDataFeatureKeys: featureKeys,
            structuredDataFaqKeys: faqKeys,
        },
        seoPage: {
            baseKey,
            featureKeys,
            stepKeys,
            faqKeys,
            relatedPaths,
        },
    },
});

const publicInformationRoutes = (locale: PublicSiteLocale): Routes =>
    PUBLIC_INFORMATION_PAGES.map(page => ({
        path: localizedPublicPath(`/${page.path}`, locale).slice(1),
        canActivate: [publicSiteLocaleGuard],
        loadComponent: async () =>
            import('./features/public/pages/public-article/public-article-page').then(m => m.PublicArticlePageComponent),
        data: {
            shell: 'public',
            publicPageKey: page.baseKey,
            seo: { titleKey: `${page.baseKey}.TITLE`, descriptionKey: `${page.baseKey}.DESCRIPTION` },
        },
    }));

// Nginx serves these localized documents for misses without rendering arbitrary URLs.
export const STATIC_NOT_FOUND_PATHS = ['404', 'ru/404'] as const;

const configuredRoutes: Routes = [
    {
        path: 'privacy-settings',
        canActivate: [authGuard],
        loadComponent: async () =>
            import('./features/profile/pages/privacy-settings/privacy-settings').then(m => m.PrivacySettingsComponent),
        data: { seo: { noIndex: true } },
    },
    {
        path: '',
        loadComponent: async () => import('./features/public/pages/landing/main').then(m => m.MainComponent),
        canActivate: [mobileShellStartGuard, loggedInGuard, publicSiteLocaleGuard],
        data: { shell: 'public', seo: { titleKey: 'SEO.LANDING_TITLE', descriptionKey: 'SEO.LANDING_DESCRIPTION' } },
    },
    {
        path: 'ru',
        loadComponent: async () => import('./features/public/pages/landing/main').then(m => m.MainComponent),
        canActivate: [loggedInGuard, publicSiteLocaleGuard],
        data: { shell: 'public', seo: { titleKey: 'SEO.LANDING_TITLE', descriptionKey: 'SEO.LANDING_DESCRIPTION' } },
    },
    ...(['en', 'ru'] as const).flatMap(locale => [
        ...PUBLIC_SEO_LANDING_ROUTES.map(page => publicSeoLanding(page, locale)),
        ...publicInformationRoutes(locale),
    ]),
    ...authRoutes,
    {
        path: 'dashboard',
        canActivate: healthRouteGuards,
        loadChildren: async () => import('./features/dashboard/dashboard.routes'),
        data: { preload: true, seo: privatePageSeo('SEO.DASHBOARD') },
    },
    {
        path: 'products',
        canActivate: [authGuard],
        loadChildren: async () => import('./features/products/product.routes'),
        data: { preload: true, seo: privatePageSeo('SEO.PRODUCTS') },
    },
    {
        path: 'meals',
        canActivate: [authGuard],
        loadChildren: async () => import('./features/meals/meals.routes'),
        data: { preload: true, seo: privatePageSeo('SEO.MEALS') },
    },
    {
        path: 'recipes',
        canActivate: [authGuard],
        loadChildren: async () => import('./features/recipes/recipe.routes'),
        data: { seo: privatePageSeo('SEO.RECIPES') },
    },
    {
        path: 'ru/explore',
        pathMatch: 'full',
        loadChildren: async () => import('./features/recipes/public-recipe.routes'),
        data: { seo: { titleKey: 'PUBLIC_RECIPES.CATALOG', descriptionKey: 'PUBLIC_RECIPES.SUBTITLE' } },
    },
    {
        path: 'explore',
        loadChildren: async () => import('./features/recipes/public-recipe.routes'),
        data: { seo: { titleKey: 'PUBLIC_RECIPES.CATALOG', descriptionKey: 'PUBLIC_RECIPES.SUBTITLE' } },
    },
    {
        path: 'shopping-lists',
        canActivate: [authGuard],
        loadChildren: async () => import('./features/shopping-lists/shopping-list.routes'),
        data: { seo: privatePageSeo('SEO.SHOPPING_LISTS') },
    },
    {
        path: 'goals',
        canActivate: healthRouteGuards,
        loadChildren: async () => import('./features/goals/goals.routes'),
        data: { seo: privatePageSeo('SEO.GOALS') },
    },
    {
        path: 'statistics',
        canActivate: healthRouteGuards,
        loadChildren: async () => import('./features/statistics/statistics.routes'),
        data: { seo: privatePageSeo('SEO.STATISTICS') },
    },
    {
        path: 'weight-history',
        canActivate: healthRouteGuards,
        loadChildren: async () => import('./features/weight-history/weight-history.routes'),
        data: { seo: privatePageSeo('SEO.WEIGHT_HISTORY') },
    },
    {
        path: 'waist-history',
        canActivate: healthRouteGuards,
        loadChildren: async () => import('./features/waist-history/waist-history.routes'),
        data: { seo: privatePageSeo('SEO.WAIST_HISTORY') },
    },
    {
        path: 'cycle-tracking',
        canActivate: healthRouteGuards,
        loadChildren: async () => import('./features/cycle-tracking/cycle-tracking.routes'),
        data: { seo: privatePageSeo('SEO.CYCLE_TRACKING') },
    },
    {
        path: 'meal-plans',
        canActivate: [authGuard],
        loadChildren: async () => import('./features/meal-plans/meal-plan.routes'),
        data: { seo: privatePageSeo('SEO.MEAL_PLANS') },
    },
    {
        path: 'weekly-check-in',
        canActivate: healthRouteGuards,
        loadChildren: async () => import('./features/weekly-check-in/weekly-check-in.routes'),
        data: { seo: privatePageSeo('SEO.WEEKLY_CHECK_IN') },
    },
    {
        path: 'nutrition-assistant',
        canMatch: [featureGuard(ASSISTANT_FEATURE)],
        canActivate: [authGuard],
        loadChildren: async () => import('./features/nutrition-assistant/nutrition-assistant.routes'),
    },
    {
        path: 'lessons',
        canActivate: [authGuard],
        loadChildren: async () => import('./features/lessons/lesson.routes'),
        data: { seo: privatePageSeo('SEO.LESSONS') },
    },
    {
        path: 'gamification',
        canActivate: [authGuard],
        loadChildren: async () => import('./features/gamification/gamification.routes'),
        data: { seo: privatePageSeo('SEO.GAMIFICATION') },
    },
    {
        path: 'fasting',
        canActivate: healthRouteGuards,
        loadChildren: async () => import('./features/fasting/fasting.routes'),
        data: { seo: privatePageSeo('SEO.FASTING') },
    },
    {
        path: 'premium',
        canActivate: [authGuard],
        loadChildren: async () => import('./features/premium/premium.routes'),
        data: { seo: privatePageSeo('SEO.PREMIUM') },
    },
    {
        path: 'profile',
        canActivate: [authGuard],
        loadChildren: async () => import('./features/profile/profile.routes'),
        data: { preload: true, seo: privatePageSeo('SEO.PROFILE') },
    },
    {
        path: 'dietologist',
        canActivate: [dietologistGuard],
        loadChildren: async () => import('./features/dietologist/dietologist.routes').then(m => m.dietologistRoutes),
        data: { seo: { titleKey: 'SEO.DIETOLOGIST', noIndex: true } },
    },
    {
        path: 'dietologist-invitations/:invitationId',
        canActivate: [authGuard],
        loadComponent: async () =>
            import('./features/dietologist/pages/invitation/dietologist-invitation-page').then(m => m.DietologistInvitationPageComponent),
        data: { seo: { titleKey: 'DIETOLOGIST_INVITATION.TITLE', noIndex: true } },
    },
    {
        path: 'recommendations',
        canActivate: healthRouteGuards,
        loadChildren: async () => import('./features/recommendations/recommendations.routes'),
        data: { seo: { titleKey: 'RECOMMENDATIONS.TITLE', noIndex: true } },
    },
    {
        path: 'privacy-policy',
        canActivate: [publicSiteLocaleGuard],
        loadComponent: async () => import('./features/public/pages/privacy-policy/privacy-policy').then(m => m.PrivacyPolicyComponent),
        data: { seo: { titleKey: 'SEO.PRIVACY_POLICY', descriptionKey: 'SEO.PRIVACY_POLICY_DESCRIPTION' } },
    },
    {
        path: 'ru/privacy-policy',
        canActivate: [publicSiteLocaleGuard],
        loadComponent: async () => import('./features/public/pages/privacy-policy/privacy-policy').then(m => m.PrivacyPolicyComponent),
        data: { seo: { titleKey: 'SEO.PRIVACY_POLICY', descriptionKey: 'SEO.PRIVACY_POLICY_DESCRIPTION' } },
    },
    ...(['en', 'ru'] as const).map((locale): Route => ({
        path: localizedPublicPath(TERMS_OF_SERVICE_PATH, locale).slice(1),
        canActivate: [publicSiteLocaleGuard],
        loadComponent: async () => import('./features/public/pages/terms-of-service/terms-of-service').then(m => m.TermsOfServiceComponent),
        data: { shell: 'public', seo: { titleKey: 'TERMS_OF_SERVICE.TITLE', descriptionKey: 'TERMS_OF_SERVICE.DESCRIPTION' } },
    })),
    ...(['en', 'ru'] as const).map((locale): Route => ({
        path: localizedPublicPath(REFUND_POLICY_PATH, locale).slice(1),
        canActivate: [publicSiteLocaleGuard],
        loadComponent: async () => import('./features/public/pages/refund-policy/refund-policy').then(m => m.RefundPolicyComponent),
        data: { shell: 'public', seo: { titleKey: 'REFUND_POLICY.TITLE', descriptionKey: 'REFUND_POLICY.SUMMARY' } },
    })),
    ...[...STATIC_NOT_FOUND_PATHS, '**'].map((path): Route => ({
        path,
        canActivate: [publicSiteLocaleGuard],
        loadComponent: async () => import('./features/public/pages/not-found/not-found').then(m => m.NotFoundComponent),
        data: { shell: 'public', seo: { titleKey: 'SEO.NOT_FOUND', noIndex: true } },
    })),
];

export const routes: Routes = requireSessionForGuardedRoutes(configuredRoutes, [authGuard, dietologistGuard]);

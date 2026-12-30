import { describe, expect, it } from 'vitest';

import prerenderRoutesContent from '../../prerender-routes.txt?raw';
import { PUBLIC_SEO_LANDING_ROUTES, SEO_PAGE_LABEL_KEYS } from './public-seo-landing-routes.config';
import { isPublicMarketingPath, localizedPublicPath, PUBLIC_MARKETING_PATHS } from './public-site-paths';

describe('public SEO landing routes config', () => {
    it('preserves SEO metadata when page content and search labels use different translation keys', () => {
        expect(PUBLIC_SEO_LANDING_ROUTES.find(page => page.path === 'food-diary')).toMatchObject({
            baseKey: 'NUTRITION_DIARY_PAGE',
            titleKey: 'SEO.FOOD_DIARY_PAGE',
            descriptionKey: 'SEO.FOOD_DIARY_PAGE_DESCRIPTION',
        });
        expect(PUBLIC_SEO_LANDING_ROUTES.find(page => page.path === 'shopping-list-for-meal-planning')).toMatchObject({
            baseKey: 'SHOPPING_LIST_MEAL_PLANNER_PAGE',
            titleKey: 'SEO.SHOPPING_LIST_MEAL_PLANNER_PAGE',
            descriptionKey: 'SEO.SHOPPING_LIST_MEAL_PLANNER_PAGE_DESCRIPTION',
        });
    });

    it('keeps route paths, labels, and related links in sync', () => {
        const routePaths = new Set<string>(PUBLIC_SEO_LANDING_ROUTES.map(route => route.path));

        expect(routePaths.size).toBe(PUBLIC_SEO_LANDING_ROUTES.length);

        const minRelated = 3;
        const maxRelated = 4;
        const inbound = new Set<string>();
        for (const route of PUBLIC_SEO_LANDING_ROUTES) {
            expect(SEO_PAGE_LABEL_KEYS[route.path]).toBe(route.titleKey);

            expect(route.relatedPaths.length).toBeGreaterThanOrEqual(minRelated);
            expect(route.relatedPaths.length).toBeLessThanOrEqual(maxRelated);
            expect(new Set(route.relatedPaths).size).toBe(route.relatedPaths.length);
            for (const relatedPath of route.relatedPaths) {
                expect(relatedPath).not.toBe(route.path);
                expect(SEO_PAGE_LABEL_KEYS[relatedPath]).toBeTruthy();
                expect(relatedPath === 'explore' || isPublicMarketingPath(`/${relatedPath}`)).toBe(true);
                inbound.add(relatedPath);
            }
        }
        for (const path of [...routePaths, 'explore']) {
            expect(inbound.has(path), path).toBe(true);
        }
    });

    it('keeps prerendered SEO routes covered by route translation bundles', () => {
        const prerenderRoutes = readPrerenderRoutes();
        for (const route of prerenderRoutes) {
            expect(isPublicMarketingPath(route)).toBe(true);
        }

        for (const route of PUBLIC_MARKETING_PATHS) {
            expect(prerenderRoutes.has(localizedPublicPath(route, 'en'))).toBe(true);
            expect(prerenderRoutes.has(localizedPublicPath(route, 'ru'))).toBe(true);
        }
    });
});

function readPrerenderRoutes(): Set<string> {
    const routes = prerenderRoutesContent
        .split(/\r?\n/u)
        .map(route => route.trim())
        .filter(route => route.length > 0);

    return new Set(routes);
}

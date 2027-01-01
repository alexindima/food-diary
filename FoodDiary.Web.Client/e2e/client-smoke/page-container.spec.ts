import { expect, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createClientApiResponse } from '../support/client-api-fixtures';
import { OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const pages = [
    { path: '/meals', first: 'fd-diary-week', next: '.layout', card: 'fd-diary-summary .fd-ui-card' },
    { path: '/meals/add', first: '.meal-manage__type', next: '.meal-manage__grid', card: 'fd-meal-items-section .fd-ui-card' },
];
// At 768px the header still spans the viewport, but card density and page gaps have already changed.
const layouts = [
    { width: 390, gutter: 8, modern: 8, classic: 10 },
    { width: 767, gutter: 8, modern: 8, classic: 10 },
    { width: 768, gutter: 23.04, modern: 13.824, classic: 23.04 },
    { width: 820, gutter: 24.6, modern: 14.76, classic: 24 },
    { width: 1440, gutter: 32, modern: 16, classic: 24 },
];
const phoneLimit = 768;
const phoneInsets = { modern: '6px', classic: '8px' };
const viewportHeight = 960;

test.use({ serviceWorkers: 'block' });

for (const uiStyle of ['modern', 'classic'] as const) {
    for (const scenario of pages) {
        test(`shared page spacing follows the viewport on ${scenario.path} in ${uiStyle}`, async ({ page }) => {
            const session = await installClientAuthApiAsync(page, userFixture({ uiStyle }));
            session.authenticated = true;
            await page.route(/\/api\/v1\/(?:meals\/overview|meal-plans\/active|client-tasks)(?:\?|$)/u, async route => {
                const request = route.request();
                await route.fulfill(createClientApiResponse(contract, request.method(), new URL(request.url()).pathname));
            });
            await page.goto(scenario.path, { waitUntil: 'domcontentloaded' });
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            const container = page.locator('.fd-page-container');
            const card = container.locator(scenario.card);
            await expect(card).toBeVisible();
            for (const layout of layouts) {
                await test.step(`${layout.width}px`, async () => {
                    await page.setViewportSize({ width: layout.width, height: viewportHeight });
                    await expect(card).toHaveCSS('padding-top', layout.width < phoneLimit ? phoneInsets[uiStyle] : '12px');
                    const bounds = await container.evaluate((root, { first, next }) => {
                        const rect = (selector: string): DOMRect => {
                            const element = root.querySelector(selector);
                            if (element === null) {
                                throw new Error(`Missing page element ${selector}`);
                            }
                            return element.getBoundingClientRect();
                        };
                        const frame = root.getBoundingClientRect();
                        const content = rect(first);
                        return {
                            headerGap: rect('fd-page-body').top - rect('fd-page-header').bottom,
                            sectionGap: rect(next).top - content.bottom,
                            bottom: Number.parseFloat(getComputedStyle(root).paddingBottom),
                            left: content.left - frame.left,
                            right: frame.right - content.right,
                        };
                    }, scenario);
                    expect(bounds.headerGap).toBeCloseTo(layout[uiStyle], 1);
                    expect(bounds.sectionGap).toBeCloseTo(layout[uiStyle], 1);
                    expect(bounds.bottom).toBeCloseTo(layout[uiStyle], 1);
                    expect(bounds.left).toBeCloseTo(layout.gutter, 1);
                    expect(bounds.right).toBeCloseTo(layout.gutter, 1);
                });
            }
        });
    }
}

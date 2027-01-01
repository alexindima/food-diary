import { expect, type Locator, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createClientApiResponse } from '../support/client-api-fixtures';
import { OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const phoneWidth = 390;
const layouts = [
    { width: phoneWidth, modern: '6px', classic: '8px' },
    { width: 820, modern: '16px', classic: '24px' },
    { width: 1440, modern: '16px', classic: '24px' },
];
const viewportHeight = 960;

test.use({ serviceWorkers: 'block' });

async function openPageAsync(page: Page, uiStyle: 'modern' | 'classic', path: '/dashboard' | '/statistics'): Promise<void> {
    await page.clock.setFixedTime(new Date('2026-04-19T12:00:00Z'));
    const session = await installClientAuthApiAsync(page, userFixture({ uiStyle, dashboardLayout: { setupHintDismissed: true } }));
    session.authenticated = true;
    await page.route(/\/api\/v1\/(?:dashboard|statistics\/summary)(?:\?|$)/u, async route => {
        const request = route.request();
        await route.fulfill(createClientApiResponse(contract, request.method(), new URL(request.url()).pathname));
    });
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
}

async function checkSurfaceAsync(card: Locator, inset: string): Promise<void> {
    await expect(card).toHaveCSS('padding-left', inset);
    await expect(card).toHaveCSS('padding-right', inset);
    const radius = await card.evaluate(element => getComputedStyle(element).getPropertyValue('--fd-radius-card').trim());
    await expect(card).toHaveCSS('border-radius', radius);
    expect(await card.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
}

async function checkHeaderAsync(card: Locator, heading: Locator, trailing: Locator, canWrap = false): Promise<void> {
    const [frame, title, end] = await Promise.all([card.boundingBox(), heading.boundingBox(), trailing.boundingBox()]);
    if (frame === null || title === null || end === null) {
        throw new Error(`Expected a visible header in ${card.toString()}`);
    }
    expect(title.x).toBeGreaterThan(frame.x);
    expect(title.y).toBeGreaterThan(frame.y);
    expect(end.x + end.width).toBeLessThanOrEqual(frame.x + frame.width);
    if (canWrap && end.y >= title.y + title.height) {
        expect(end.x).toBeGreaterThanOrEqual(title.x);
        return;
    }
    expect(title.x + title.width).toBeLessThanOrEqual(end.x);
    const middle = end.y + end.height / 2;
    expect(middle).toBeGreaterThan(title.y);
    expect(middle).toBeLessThan(title.y + title.height);
}

for (const uiStyle of ['modern', 'classic'] as const) {
    test(`dashboard widget titles leave room for history controls in ${uiStyle}`, async ({ page }) => {
        await openPageAsync(page, uiStyle, '/dashboard');
        const water = page.locator('.hydration-card[aria-busy="false"]');
        const history = water.getByRole('button', { name: 'History', exact: true });
        const weight = page.locator('.weight-trend-card[data-measurement-kind="weight"]');
        const weightHistory = weight.getByRole('link', { name: /History/ });
        const advice = page.locator('.daily-advice-card[aria-busy="false"]');
        await expect(advice.getByRole('heading', { name: 'Daily tip', level: 3 })).toBeVisible();
        await expect(weightHistory).toBeVisible();
        await expect(history).toBeEnabled();
        for (const layout of layouts) {
            const { width } = layout;
            await test.step(`${width}px`, async () => {
                await page.setViewportSize({ width, height: viewportHeight });
                // Dashboard cards use their own compact inset above the phone breakpoint.
                for (const card of [water, weight, advice]) {
                    await checkSurfaceAsync(card, width === phoneWidth ? layout[uiStyle] : '12px');
                }
                if (width === phoneWidth) {
                    await expect(weightHistory).toHaveCSS('min-block-size', '44px');
                    await expect(history).toHaveCSS('min-block-size', '44px');
                }
                await checkHeaderAsync(weight, weight.getByRole('heading', { level: 3 }), weightHistory);
                await checkHeaderAsync(water, water.getByText('Hydration', { exact: true }), history);
                await history.click();
                await water.getByRole('button', { name: 'Back to water card' }).click();
                await expect(history).toBeVisible();
            });
        }
    });

    test(`statistics card heading and description fit the shared surface in ${uiStyle}`, async ({ page }) => {
        await openPageAsync(page, uiStyle, '/statistics');
        const card = page.locator('fd-statistics-diet-stability-card .fd-ui-card');
        const title = card.getByRole('heading', { name: 'Macros and fiber', level: 2 });
        const description = card.getByText('Daily average / goal', { exact: true });
        await expect(title).toBeVisible();
        await expect(description).toBeVisible();
        for (const layout of layouts) {
            const { width } = layout;
            await test.step(`${width}px`, async () => {
                await page.setViewportSize({ width, height: viewportHeight });
                await checkSurfaceAsync(card, layout[uiStyle]);
                await checkHeaderAsync(card, title, description, true);
            });
        }
    });
}

import { expect, type Locator, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createClientApiResponse } from '../support/client-api-fixtures';
import { OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const phoneWidth = 390;
const tabletWidth = 820;
const desktopWidth = 1440;
const viewportHeight = 960;
const desktopFrom = 768;
const dashboardWidths = [phoneWidth, desktopFrom - 1, desktopFrom, tabletWidth, desktopWidth];
const statisticsInsets = { modern: '16px', classic: '24px' };
const desktopCenter = 22;
const phoneOffset = 4;
const centerTolerance = 1.5;
const historyHeights = { phone: 44, weight: 36, water: 34 };
const phone = {
    modern: { inset: '6px', historyCenter: 19 },
    classic: { inset: '8px', historyCenter: 21 },
};
type Bounds = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;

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

async function boundsAsync(locator: Locator): Promise<Bounds> {
    const rect = await locator.boundingBox();
    if (rect === null) {
        throw new Error(`Expected a visible element: ${locator.toString()}`);
    }
    return rect;
}

function checkCenter(frame: Bounds, item: Bounds, target: number, label: string): void {
    const top = item.y - frame.y;
    expect(top, label).toBeGreaterThanOrEqual(0);
    expect(Math.abs(top + item.height / 2 - target), label).toBeLessThanOrEqual(centerTolerance);
}

async function checkHeaderAsync(
    card: Locator,
    heading: Locator,
    trailing: Locator,
    history?: { center: number; height: number },
): Promise<void> {
    const [frame, title, end] = await Promise.all([boundsAsync(card), boundsAsync(heading), boundsAsync(trailing)]);
    expect(title.x).toBeGreaterThan(frame.x);
    expect(title.y).toBeGreaterThan(frame.y);
    expect(end.x + end.width).toBeLessThanOrEqual(frame.x + frame.width);
    if (history !== undefined) {
        checkCenter(frame, title, history.center, heading.toString());
        expect(end.height).toBeCloseTo(history.height, 0);
        // On phones the hit area extends below the visible text.
        checkCenter(frame, end, history.center + (history.height === historyHeights.phone ? phoneOffset : 0), trailing.toString());
    } else if (end.y >= title.y + title.height) {
        expect(end.x).toBeGreaterThanOrEqual(title.x);
        return;
    }
    expect(title.x + title.width).toBeLessThanOrEqual(end.x);
    const middle = end.y + end.height / 2;
    expect(middle).toBeGreaterThan(title.y);
    expect(middle).toBeLessThan(title.y + title.height);
}

async function checkSummaryAsync(page: Page, center: number, mobile: boolean): Promise<void> {
    const card = page.locator('fd-day-nutrition-summary .day-summary');
    const [frame, overview, title, help, side, pulse] = await Promise.all([
        boundsAsync(card),
        boundsAsync(card.locator('.overview')),
        boundsAsync(card.locator('h2')),
        boundsAsync(card.locator('.info button')),
        boundsAsync(card.locator('.day-summary__details')),
        boundsAsync(card.locator('.day-summary__details h3')),
    ]);
    checkCenter(frame, title, center, 'Day summary');
    checkCenter(frame, help, center + (mobile ? phoneOffset : 0), 'Summary help');
    if (side.x >= overview.x + overview.width) {
        if (!mobile) {
            checkCenter(frame, pulse, center, 'Day pulse');
        }
    } else {
        // The container, not the viewport, decides when the pulse moves under the ring.
        expect(side.y).toBeGreaterThanOrEqual(overview.y + overview.height);
        expect(pulse.y).toBeGreaterThanOrEqual(side.y);
    }
}

async function checkTouchRowAsync(card: Locator, title: Locator, action: Locator): Promise<void> {
    const [frame, label, hit] = await Promise.all([boundsAsync(card), boundsAsync(title), boundsAsync(action)]);
    checkCenter(frame, label, desktopCenter, title.toString());
    checkCenter(frame, hit, desktopCenter, action.toString());
    expect(hit.height).toBeGreaterThanOrEqual(historyHeights.phone);
    expect(label.x + label.width).toBeLessThanOrEqual(hit.x);
}

for (const uiStyle of ['modern', 'classic'] as const) {
    test(`dashboard widget titles leave room for history controls in ${uiStyle}`, async ({ page }) => {
        await openPageAsync(page, uiStyle, '/dashboard');
        const water = page.locator('.hydration-card[aria-busy="false"]');
        const history = water.getByRole('button', { name: 'History', exact: true });
        const weight = page.locator('.weight-trend-card[data-measurement-kind="weight"]');
        const weightHistory = weight.getByRole('link', { name: /History/ });
        const advice = page.locator('.daily-advice-card[aria-busy="false"]');
        const tip = advice.getByRole('heading', { name: 'Daily tip', level: 3 });
        const cycle = page.locator('.cycle-summary-card[aria-busy="false"]');
        const setup = cycle.locator('.cycle-summary-card__setup h3');
        await expect(setup).toBeVisible();
        await expect(tip).toBeVisible();
        await expect(weightHistory).toBeVisible();
        await expect(history).toBeEnabled();
        for (const width of dashboardWidths) {
            await test.step(`${width}px`, async () => {
                await page.setViewportSize({ width, height: viewportHeight });
                const mobile = width < desktopFrom;
                // Dashboard cards use their own compact inset above the phone breakpoint.
                for (const card of [water, weight, advice, cycle]) {
                    await checkSurfaceAsync(card, mobile ? phone[uiStyle].inset : '12px');
                }
                if (!mobile) {
                    checkCenter(await boundsAsync(cycle), await boundsAsync(setup), desktopCenter, 'Cycle setup');
                    checkCenter(await boundsAsync(advice), await boundsAsync(tip), desktopCenter, 'Daily tip');
                }
                const center = mobile ? phone[uiStyle].historyCenter : desktopCenter;
                await checkHeaderAsync(weight, weight.getByRole('heading', { level: 3 }), weightHistory, {
                    center,
                    height: mobile ? historyHeights.phone : historyHeights.weight,
                });
                await checkHeaderAsync(water, water.getByText('Hydration', { exact: true }), history, {
                    center,
                    height: mobile ? historyHeights.phone : historyHeights.water,
                });
                await checkSummaryAsync(page, center, mobile);
                await history.click();
                await water.getByRole('button', { name: 'Back to water card' }).click();
                await expect(history).toBeVisible();
            });
        }
    });

    test.describe('touch tablet', () => {
        test.use({ hasTouch: true, viewport: { width: tabletWidth, height: viewportHeight } });

        test(`keeps the full hit targets and aligns the inline editor in ${uiStyle}`, async ({ page }) => {
            await openPageAsync(page, uiStyle, '/dashboard');
            const water = page.locator('.hydration-card[aria-busy="false"]');
            const weight = page.locator('.weight-trend-card[data-measurement-kind="weight"]');
            const history = water.getByRole('button', { name: 'History', exact: true });
            await expect(history).toBeEnabled();
            await checkSummaryAsync(page, desktopCenter, false);
            await checkTouchRowAsync(water, water.getByText('Hydration', { exact: true }), history);
            await checkTouchRowAsync(weight, weight.getByRole('heading', { level: 3 }), weight.getByRole('link', { name: /History/ }));
            const initial = await boundsAsync(weight);
            await weight.locator('.weight-trend-card__action button').click();
            const close = weight.locator('.measurement-panel__close button');
            await expect(close).toBeVisible();
            await checkTouchRowAsync(weight, weight.locator('.measurement-panel h3'), close);
            const opened = await boundsAsync(weight);
            expect(opened.height).toBeCloseTo(initial.height, 0);
            await close.click();
            await expect(weight.getByRole('link', { name: /History/ })).toBeVisible();
        });
    });

    test(`statistics card heading and description fit the shared surface in ${uiStyle}`, async ({ page }) => {
        await openPageAsync(page, uiStyle, '/statistics');
        const card = page.locator('fd-statistics-diet-stability-card .fd-ui-card');
        const title = card.getByRole('heading', { name: 'Macros and fiber', level: 2 });
        const description = card.getByText('Daily average / goal', { exact: true });
        await expect(title).toBeVisible();
        await expect(description).toBeVisible();
        for (const width of [phoneWidth, tabletWidth, desktopWidth]) {
            await test.step(`${width}px`, async () => {
                await page.setViewportSize({ width, height: viewportHeight });
                await checkSurfaceAsync(card, width === phoneWidth ? phone[uiStyle].inset : statisticsInsets[uiStyle]);
                await checkHeaderAsync(card, title, description);
            });
        }
    });
}

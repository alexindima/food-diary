import { expect, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const api = new OpenApiFixtures();
const height = 900;
const phone = 390;
const widths = [
    { width: 320, columns: 1 },
    { width: phone, columns: 1 },
    { width: 820, columns: 1 },
    { width: 1440, columns: 2 },
];
const analysisPlaceholderCount = 4;
const weekLength = 7;
const mealsPerDay = 3;
const calories = 1900;
const week = {
    totalCalories: weekLength * calories,
    avgDailyCalories: calories,
    avgProteins: 90,
    avgFats: 60,
    avgCarbs: 250,
    mealsLogged: weekLength * mealsPerDay,
    daysLogged: weekLength,
    totalHydrationMl: 12600,
    avgDailyHydrationMl: 1800,
    hydrationDaysLogged: weekLength,
};
const days = ['14', '15', '16', '17', '18', '19', '20'].map(date => ({
    date: `2026-12-${date}`,
    calories,
    mealCount: mealsPerDay,
    breakfastCalories: 500,
    lunchCalories: 800,
    dinnerCalories: 600,
    snackCalories: 0,
    otherCalories: 0,
}));
const report = {
    thisWeek: { ...week, days },
    lastWeek: week,
    trends: { calorieChange: 0, proteinChange: 0, fatChange: 0, carbChange: 0, hydrationChange: 0, mealsLoggedChange: 0 },
    suggestions: [],
};

async function cardInsetsAsync(page: Page): Promise<string[]> {
    return page.locator('.check-in').evaluate(element => {
        const selectors = ['.panorama', '.metrics', 'fd-weekly-analysis .fd-ui-card', 'fd-weekly-days .fd-ui-card'];
        return selectors.flatMap(selector => {
            const surface = element.querySelector(selector);
            if (surface === null) {
                throw new Error(`Missing weekly surface ${selector}`);
            }
            const { paddingLeft, paddingRight } = getComputedStyle(surface);
            return [paddingLeft, paddingRight];
        });
    });
}

async function measureChartsAsync(page: Page, loading: boolean): Promise<number[]> {
    const grid = page.locator('.check-in__grid');
    const chart = grid.locator(loading ? '.days-loader .bars' : 'fd-weekly-days fd-ui-trend-chart');
    await expect(chart).toBeVisible();
    const heights: number[] = [];
    for (const { width, columns } of widths) {
        await page.setViewportSize({ width, height });
        const layout = await grid.evaluate(element => ({
            columns: getComputedStyle(element).gridTemplateColumns.split(' ').length,
            overflow: element.scrollWidth > element.clientWidth + 1 || document.documentElement.scrollWidth > window.innerWidth,
        }));
        expect(layout, `Weekly layout at ${width}px during ${loading ? 'loading' : 'review'}`).toEqual({ columns, overflow: false });
        heights.push(await chart.evaluate(element => element.getBoundingClientRect().height));
        if (!loading) {
            expect(new Set(await cardInsetsAsync(page)).size, `Weekly card insets at ${width}px`).toBe(1);
            await checkRefreshAsync(page);
            const axis = chart.locator('fd-ui-bar-chart-axis');
            const measuredGap = await axis
                .locator('.fd-ui-bar-chart__axis-sizer')
                .evaluate(element => getComputedStyle(element).paddingRight);
            await expect(axis.locator('.fd-ui-bar-chart__axis-label').first()).toHaveCSS('right', measuredGap);
        }
    }
    return heights;
}

async function checkRefreshAsync(page: Page): Promise<void> {
    const card = page.locator('fd-weekly-analysis fd-ui-card');
    const status = card.locator('fd-analysis-status');
    const original = await status.evaluateHandle(element => element);
    const bounds = await card.boundingBox();
    let release!: () => void;
    const pending = new Promise<void>(resolve => {
        release = resolve;
    });
    await page.route(
        '**/api/v1/weekly-check-in/analyses?*',
        async route => {
            await pending;
            await route.fallback();
        },
        { times: 1 },
    );
    try {
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await expect(card.locator('.fd-ui-card')).toHaveAttribute('aria-busy', 'true');
        const indicator = card.locator('fd-ui-loader');
        await expect(indicator).toBeVisible();
        await expect(indicator).toHaveCSS('pointer-events', 'none');
        await expect(card.locator('fd-skeleton')).toHaveCount(0);
        await expect(status).toBeVisible();
        expect(await status.evaluate((element, previous) => element === previous, original)).toBe(true);
        expect(await card.boundingBox()).toEqual(bounds);
    } finally {
        release();
    }
    await expect(card.locator('fd-ui-loader')).toHaveCount(0);
    expect(await status.evaluate((element, previous) => element === previous, original)).toBe(true);
    await original.dispose();
}

test.use({ locale: 'ru', timezoneId: 'UTC', serviceWorkers: 'block', hasTouch: true, viewport: { width: phone, height } });

for (const uiStyle of ['modern', 'classic'] as const) {
    test(`Weekly check-in in ${uiStyle} aligns cards and reserves the chart height while loading`, async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-12-26T12:00:00Z'));
        const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru', timeZoneId: 'UTC', uiStyle }));
        session.authenticated = true;
        let release!: () => void;
        const pending = new Promise<void>(resolve => {
            release = resolve;
        });
        await page.route('**/api/v1/weekly-goals?*', async route => route.fulfill({ status: 204 }));
        await page.route('**/api/v1/weekly-check-in/analyses?*', async route => {
            await pending;
            await route.fulfill(jsonFixture(api, 'GET', route.request().url(), { weeks: [] }));
        });
        await page.route('**/api/v1/weekly-check-in?*', async route => {
            await pending;
            await route.fulfill(jsonFixture(api, 'GET', route.request().url(), report));
        });
        let loading: number[];
        try {
            await page.goto('/weekly-check-in?weekStart=2026-12-14', { waitUntil: 'domcontentloaded' });
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            const analysis = page.locator('fd-weekly-analysis');
            await expect(analysis.locator('[aria-busy="true"] [inert][aria-hidden="true"] fd-skeleton')).toHaveCount(
                analysisPlaceholderCount,
            );
            await expect(analysis.locator('fd-ui-loader [role="status"]')).toHaveAccessibleName(/.+/u);
            await expect(analysis.locator('fd-analysis-status')).toHaveCount(0);
            loading = await measureChartsAsync(page, true);
        } finally {
            release();
        }
        await expect(page.locator('.check-in fd-page-skeleton')).toHaveCount(0);
        await expect(page.locator('fd-analysis-status')).toBeVisible();
        await expect(page.locator('fd-weekly-analysis [aria-busy="true"], fd-weekly-analysis fd-skeleton')).toHaveCount(0);
        expect(await measureChartsAsync(page, false)).toEqual(loading);
        await page.locator('.check-in').evaluate(element => {
            element.style.setProperty('--fd-space-card-padding-x', '13px');
        });
        expect(new Set(await cardInsetsAsync(page))).toEqual(new Set(['13px']));
    });
}

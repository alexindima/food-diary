import { expect, type Locator, test } from '@playwright/test';

import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const week = ['01', '02', '03', '04', '05', '06', '07'].map(day => `2025-12-${day}`);
const protein = 150;
const proteinEnergy = 4;
const mobile = 390;
const desktop = 1680;
const viewports = [mobile, desktop];
const viewportHeight = 1000;
const summary = {
    nutrition: week.map(day => {
        const logged = day !== '2025-12-03';
        const grams = logged ? protein : 0;
        return {
            dateFrom: `${day}T00:00:00Z`,
            dateTo: `${day}T23:59:59Z`,
            totalCalories: grams * proteinEnergy,
            totalProteins: grams,
            averageProteins: grams,
            averageCarbs: 0,
            averageFats: 0,
            averageFiber: 0,
            totalCarbs: 0,
            totalFats: 0,
            totalFiber: 0,
            trackedDayCount: Number(logged),
            mealCount: Number(logged),
        };
    }),
    days: week.map(date => ({ date, proteinGoal: protein, waterByTimeMl: [0, 0, 0, 0, 0], meals: [] })),
    weight: [],
    waist: [],
};

async function gapOffsetAsync(chart: Locator): Promise<number> {
    return chart.evaluate(async element => {
        await Promise.all(element.getAnimations({ subtree: true }).map(async animation => animation.finished.catch(() => undefined)));
        const baseline = element.querySelector('.fd-ui-bar-chart__categorical-baseline');
        const marker = element.querySelector('.trend__column--missing .trend__value');
        if (baseline === null || marker === null) {
            throw new Error('Expected both a chart baseline and a missing day');
        }
        return baseline.getBoundingClientRect().top - marker.getBoundingClientRect().bottom;
    });
}

test.use({ reducedMotion: 'no-preference', serviceWorkers: 'block' });

test('statistics shows the planned target over empty fortnights and fits dates to the chart width', async ({ page }) => {
    const start = Date.parse('2026-06-27T00:00:00Z');
    const dayMs = 86_400_000;
    const length = 184;
    const days = Array.from({ length }, (_, index) => ({
        date: new Date(start + index * dayMs).toISOString().slice(0, '2026-06-27'.length),
        fiberGoal: 13,
        waterByTimeMl: [0, 0, 0, 0, 0],
        meals: [],
    }));
    const session = await installClientAuthApiAsync(page);
    session.authenticated = true;
    const path = '/api/v1/statistics/summary';
    const response = jsonFixture(contract, 'GET', path, { days, nutrition: [], weight: [], waist: [] });
    await page.route(
        url => url.pathname === path,
        async route => route.fulfill(response),
    );
    await page.clock.setFixedTime(new Date('2026-12-27T12:00:00Z'));
    await page.goto('/statistics?range=custom&dateFrom=2026-06-27&dateTo=2026-12-27&nutritionTab=fiber');
    const chart = page.locator('.report fd-ui-trend-chart');
    const target = chart.locator('.trend__targets path').first();
    const toggles = page.locator('.trend-modes button');
    const groups = 14;
    await expect(chart.locator('.trend__column--missing')).toHaveCount(groups);
    await page.evaluate(async () => {
        await document.fonts.ready;
    });
    for (const width of viewports) {
        await page.setViewportSize({ width, height: viewportHeight });
        await expect
            .poll(async () =>
                chart.locator('.trend__date:visible').evaluateAll(labels => {
                    const boxes = labels.map(label => label.getBoundingClientRect());
                    return boxes.every((box, index) => index === 0 || (boxes[index - 1]?.right ?? 0) < box.left) ? boxes.length : 0;
                }),
            )
            .toBeGreaterThan(1);
        if (width === desktop) {
            await expect(chart.locator('.trend__date:visible')).toHaveCount(groups);
        }
        for (const mode of [toggles.last(), toggles.first()]) {
            await mode.click();
            await expect(target).toHaveAttribute('d', /^M0,[^M]+H100$/u);
            const offsets = await chart.locator('.trend__date:visible').evaluateAll(labels =>
                labels.map(label => {
                    const date = label.getBoundingClientRect();
                    const slot = label.closest('button')?.getBoundingClientRect();
                    return slot === undefined ? Infinity : Math.abs(date.left + date.width / 2 - slot.left - slot.width / 2);
                }),
            );
            expect(Math.max(...offsets)).toBeLessThan(1);
        }
    }
});

for (const width of viewports) {
    test(`statistics keeps missing days and axis stable between chart modes at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: viewportHeight });
        const session = await installClientAuthApiAsync(page);
        session.authenticated = true;
        const path = '/api/v1/statistics/summary';
        const response = jsonFixture(contract, 'GET', path, summary);
        await page.route(
            url => url.pathname === path,
            async route => route.fulfill(response),
        );
        await page.goto('/statistics?range=custom&dateFrom=2025-12-01&dateTo=2025-12-07&nutritionTab=protein');
        const chart = page.locator('.report fd-ui-trend-chart');
        await expect(chart.locator('.trend__column--missing')).toHaveCount(1);
        await page.evaluate(async () => {
            await document.fonts.ready;
        });
        const initial = await gapOffsetAsync(chart);
        expect(initial).toBeGreaterThan(0);
        const axis = chart.locator('.trend__axis');
        await axis.evaluate(element => {
            element.addEventListener('animationstart', () => {
                element.setAttribute('data-axis-animated', 'true');
            });
        });
        const toggles = page.locator('.trend-modes button');
        await toggles.last().click();
        await expect(chart.locator('.trend--line')).toBeVisible();
        expect(await gapOffsetAsync(chart)).toBeCloseTo(initial);
        await expect(axis).not.toHaveAttribute('data-axis-animated', 'true');
        await toggles.first().click();
        expect(await gapOffsetAsync(chart)).toBeCloseTo(initial);
        await expect(chart.locator('.trend__column--missing .trend__value')).toBeVisible();
    });
}

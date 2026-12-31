import { expect, type Locator, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const api = new OpenApiFixtures();
const narrow = { width: 320, height: 680 };
const phone = { width: 390, height: 844 };
const minTouchHeight = 44;
const readerLayouts = [
    { width: narrow.width, sidebar: false },
    { width: 820, sidebar: false },
    { width: 900, sidebar: false },
    { width: 901, sidebar: true },
    { width: 1440, sidebar: true },
];
const metricCount = 4;
const optionCount = 3;
const period = {
    id: fixtureUuid('weekly-detail'),
    status: 'ready',
    viewed: true,
    trial: false,
    localStart: '2026-12-21',
    localEnd: '2026-12-27',
    startUtc: '2026-12-21T00:00:00Z',
    endUtc: '2026-12-28T00:00:00Z',
    timeZoneId: 'UTC',
};
const week = {
    totalCalories: 13300,
    avgDailyCalories: 1900,
    avgProteins: 90,
    avgFats: 60,
    avgCarbs: 250,
    mealsLogged: 21,
    daysLogged: 7,
    totalHydrationMl: 12600,
    avgDailyHydrationMl: 1800,
};
const report = {
    period,
    loggedDays: week.daysLogged,
    comparableDays: week.daysLogged,
    limited: false,
    diaryChanged: false,
    summary: 'Вы вели дневник каждый день.',
    strengths: [],
    observations: [],
    recommendations: [{ title: 'Разнообразьте гарнир к обеду' }],
    comparisons: [{ metric: 'kcal', days: week.daysLogged, goal: 2000, recorded: week.avgDailyCalories }],
};

async function openWeekAsync(page: Page, uiStyle: 'modern' | 'classic'): Promise<void> {
    await page.clock.setFixedTime(new Date('2027-01-02T12:00:00Z'));
    const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru', timeZoneId: 'UTC', uiStyle }));
    session.authenticated = true;
    await page.route('**/api/v1/weekly-goals?*', async route => route.fulfill({ status: 204 }));
    const base = '**/api/v1/weekly-check-in';
    const routes = new Map<string, unknown>([
        [
            `${base}?*`,
            {
                thisWeek: week,
                lastWeek: week,
                trends: { calorieChange: 0, proteinChange: 0, fatChange: 0, carbChange: 0, hydrationChange: 0, mealsLoggedChange: 0 },
                suggestions: [],
            },
        ],
        [`${base}/analyses?*`, { selected: period, weeks: [period] }],
        [`${base}/analyses/${period.id}`, report],
    ]);
    for (const [pattern, body] of routes) {
        await page.route(pattern, async route => route.fulfill(jsonFixture(api, 'GET', route.request().url(), body)));
    }
    await page.goto(`/weekly-check-in?weekStart=${period.localStart}`);
    await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
}

async function expectDialogFitsAsync(dialog: Locator): Promise<void> {
    await expect(dialog.locator('.fd-ui-dialog__body')).toBeVisible();
    const overflow = await dialog
        .locator('.fd-ui-dialog__body, .fd-ui-dialog__footer, button, strong')
        .evaluateAll(elements =>
            elements.filter(element => element.scrollWidth > element.clientWidth + 1).map(element => element.getAttribute('class')),
        );
    expect(overflow).toEqual([]);
}

test.use({ locale: 'ru', timezoneId: 'UTC', serviceWorkers: 'block', hasTouch: true, viewport: narrow });

for (const uiStyle of ['modern', 'classic'] as const) {
    test.describe(`Weekly dialogs in ${uiStyle}`, () => {
        test('keeps the archive reachable on both sides of the reader breakpoint', async ({ page }) => {
            await openWeekAsync(page, uiStyle);
            await page.getByRole('button', { name: 'Читать разбор' }).click();
            const reader = page.locator('fd-analysis-dialog');
            const archive = reader.getByRole('button', { name: 'История разборов' });
            const entry = reader.locator('fd-analysis-history button');
            const remove = reader.getByRole('button', { name: 'Удалить отчёт' });
            await expect(reader.locator('article')).toContainText(report.summary);
            const geometry = await reader.locator('fd-analysis-facts .bar').evaluate(bar => {
                const track = bar.getBoundingClientRect();
                const marker = bar.querySelector('i')?.getBoundingClientRect();
                if (marker === undefined) {
                    throw new Error('Missing weekly goal marker');
                }
                return {
                    height: track.height,
                    markerHeight: marker.height,
                    above: track.top - marker.top,
                    below: marker.bottom - track.bottom,
                };
            });
            expect(geometry.height).toBeGreaterThan(0);
            expect(geometry.markerHeight).toBe(geometry.height * 2);
            expect(geometry.above).toBeCloseTo(geometry.below);
            await remove.click();
            await expect(reader.getByRole('button', { name: 'Удалить навсегда' })).toBeVisible();
            await expectDialogFitsAsync(reader);
            await reader.getByRole('button', { name: 'Отмена' }).click();
            await expect(remove).toBeVisible();
            await archive.click();
            await entry.click();
            await expect(reader.locator('article')).toContainText(report.summary);
            for (const { width, sidebar } of readerLayouts) {
                await page.setViewportSize({ width, height: 960 });
                await expect(archive).toBeVisible({ visible: !sidebar });
                await expect(entry).toBeVisible({ visible: sidebar });
                await expectDialogFitsAsync(reader);
            }
        });

        test('fits four metrics in two rows and keeps all three goal options in one touch-sized row', async ({ page }) => {
            await openWeekAsync(page, uiStyle);
            await page.getByRole('button', { name: 'Подробнее о показателях недели' }).click();
            const review = page.locator('.weekly-review-dialog');
            const metrics = review.locator('.weekly-review-dialog__metric');
            await expect(metrics).toHaveCount(metricCount);
            for (const viewport of [narrow, phone]) {
                await page.setViewportSize(viewport);
                const rows = await metrics.evaluateAll(items => items.map(item => item.getBoundingClientRect().top));
                expect(new Set(rows).size).toBe(2);
                await expectDialogFitsAsync(review);
            }
            await page.keyboard.press('Escape');
            await expect(review).toBeHidden();
            await page.locator('fd-weekly-goal-content button').click();
            const goal = page.locator('.weekly-goal-dialog');
            const options = goal.getByRole('radio');
            await expect(options).toHaveCount(optionCount);
            await goal.getByRole('switch').click();
            await expect(goal.locator('fd-ui-time-input')).toBeVisible();
            for (const viewport of [phone, narrow]) {
                await page.setViewportSize(viewport);
                const sizes = await options.evaluateAll(items =>
                    items.map(item => {
                        const { top, height } = item.getBoundingClientRect();
                        return { top, height };
                    }),
                );
                expect(new Set(sizes.map(size => size.top)).size).toBe(1);
                expect(Math.min(...sizes.map(size => size.height))).toBeGreaterThanOrEqual(minTouchHeight);
                await expectDialogFitsAsync(goal);
            }
        });
    });
}

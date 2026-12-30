import { expect, type Locator, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const week = ['01', '02', '03', '04', '05', '06', '07'].map(day => `2025-12-${day}`);
const protein = 150;
const proteinEnergy = 4;
const goalGap = { index: 3, before: 2258, after: 2007 };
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
    days: week.map((date, index) => {
        const calories = index < goalGap.index ? goalGap.before : goalGap.after;
        return {
            date,
            calorieGoal: index === goalGap.index ? null : calories,
            proteinGoal: protein,
            waterByTimeMl: [0, 0, 0, 0, 0],
            meals: [],
        };
    }),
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

async function verifyTrendNavigationAsync(panel: Locator, comparison: Locator, width: number): Promise<void> {
    await expect(panel.page().locator('.overview__note').first()).toHaveText(/^(?:Days logged|Дни с записями) · 6\/7$/u);
    const selection = panel.locator('fd-statistics-trend-selection');
    await expect(selection).toBeVisible({ visible: width === mobile });
    const navigation = width === mobile ? selection : panel.page().locator('.detail__header');
    const columns = panel.locator('.trend__column');
    await expect(selection.locator('.selection__reference')).toContainText(/No entries|Нет записей/u);
    await expect(selection.locator('.selection__delta strong')).toHaveText('—');
    await columns.first().click();
    await expect(navigation.locator('button').first()).toBeDisabled();
    await expect(selection.locator('.selection__reference strong')).toHaveText(/200 (?:g|г)/u);
    await navigation.locator('button').last().press('Enter');
    await expect(columns.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(selection.locator('.selection__reference strong')).toHaveText(/100 (?:g|г)/u);
    await expect(comparison.locator('strong')).toHaveText(/\+50 (?:g|г)/u);
    await expect(selection.locator('.selection__delta strong')).toHaveText(/\+50 (?:g|г)/u);
}

test.use({ reducedMotion: 'no-preference', serviceWorkers: 'block' });

test.describe('statistics touch layout', () => {
    const phone = { width: 590, height: viewportHeight };
    const tablet = { width: 769, height: viewportHeight };
    const touchSize = 44;
    test.use({ hasTouch: true, isMobile: true, viewport: phone });

    for (const uiStyle of ['modern', 'classic'] as const) {
        test(`matches the loaded filters and keeps both chart modes tappable in ${uiStyle}`, async ({ page }) => {
            const session = await installClientAuthApiAsync(page, userFixture({ uiStyle }));
            session.authenticated = true;
            const path = '/api/v1/statistics/summary';
            const response = jsonFixture(contract, 'GET', path, summary);
            let release!: () => void;
            const pending = new Promise<void>(resolve => {
                release = resolve;
            });
            await page.route(
                url => url.pathname === path,
                async route => {
                    await pending;
                    await route.fulfill(response);
                },
            );

            const placeholder = page.locator('fd-page-skeleton .trend-filter-placeholder');
            let reservedHeight: number;
            try {
                await page.goto('/statistics?range=custom&dateFrom=2025-12-01&dateTo=2025-12-07&nutritionTab=protein');
                await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
                await expect(placeholder).toBeVisible();
                reservedHeight = await placeholder.evaluate(node => node.getBoundingClientRect().height);
            } finally {
                release();
            }
            const metrics = page.locator('.report .trend-metrics');
            await expect(metrics).toBeVisible();
            expect(await metrics.evaluate(node => node.getBoundingClientRect().height)).toBeCloseTo(reservedHeight);

            // With the sidebar open, the chart only has room for icons.
            await page.setViewportSize(tablet);
            const segments = page.locator('.report .trend-modes fd-ui-button');
            await expect(segments).toHaveCount(2);
            for (const segment of await segments.all()) {
                const button = segment.getByRole('button');
                const width = await segment.evaluate(node => node.getBoundingClientRect().width);
                const bounds = await button.boundingBox();
                expect(bounds?.width).toBeGreaterThanOrEqual(touchSize);
                expect(bounds?.height).toBeGreaterThanOrEqual(touchSize);
                expect(bounds?.width).toBeCloseTo(width);
            }
            await segments.last().tap({ position: { x: 3, y: touchSize / 2 } });
            await expect(segments.last().getByRole('button')).toHaveAttribute('aria-pressed', 'true');
            await segments.first().tap();
            await expect(segments.first().getByRole('button')).toHaveAttribute('aria-pressed', 'true');
        });
    }
});

test.describe('statistics overview on narrow phones', () => {
    test.use({ viewport: { width: 320, height: 740 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });

    for (const uiStyle of ['modern', 'classic'] as const) {
        test(`keeps the empty overview on one line per caption while comparing in ${uiStyle}`, async ({ page }) => {
            const session = await installClientAuthApiAsync(page, userFixture({ uiStyle, language: 'ru' }));
            session.authenticated = true;
            const path = '/api/v1/statistics/summary';
            const empty = jsonFixture(contract, 'GET', path, { days: [], nutrition: [], weight: [], waist: [] });
            let release!: () => void;
            const pending = new Promise<void>(resolve => {
                release = resolve;
            });
            await page.route(
                url => url.pathname === path,
                async route => {
                    if (new URL(route.request().url()).searchParams.get('bodyDateFrom') === '2025-11-24') {
                        await pending;
                    }
                    await route.fulfill(empty);
                },
            );

            const notes = page.locator('.report fd-statistics-overview-card .overview__note');
            const captions = notes.first().or(notes.nth(1));
            try {
                await page.goto('/statistics?range=custom&dateFrom=2025-12-01&dateTo=2025-12-07');
                await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
                await expect(captions).toHaveText(['Сравниваем…', 'План на день']);
                await page.evaluate(async () => {
                    await document.fonts.ready;
                });
                await checkCaptionFitAsync(captions);
            } finally {
                release();
            }
            await expect(captions).toHaveText(['Нет сравнения', 'План на день']);
            await checkCaptionFitAsync(captions);
        });
    }
});

async function checkCaptionFitAsync(captions: Locator): Promise<void> {
    for (const caption of await captions.all()) {
        const fits = await caption.evaluate(node => {
            const height = Number.parseFloat(getComputedStyle(node).lineHeight);
            return node.getBoundingClientRect().height <= height + 1 && node.scrollWidth <= node.clientWidth;
        });
        expect(fits).toBe(true);
    }
}

test('statistics compares periods with aligned bars or a separate line and keeps gaps in the previous period', async ({ page }) => {
    const session = await installClientAuthApiAsync(page);
    session.authenticated = true;
    const path = '/api/v1/statistics/summary';
    const difference = 50;
    const priorGrams = [protein + difference, protein - difference, protein, null, protein, protein, protein];
    const firstDay = 24;
    const nutrition = summary.nutrition.map((entry, index) => {
        const date = `2025-11-${firstDay + index}`;
        const grams = priorGrams[index] ?? 0;
        return {
            ...entry,
            dateFrom: `${date}T00:00:00Z`,
            dateTo: `${date}T23:59:59Z`,
            totalCalories: grams * proteinEnergy,
            totalProteins: grams,
            averageProteins: grams,
            trackedDayCount: Number(grams > 0),
            mealCount: Number(grams > 0),
        };
    });
    const current = jsonFixture(contract, 'GET', path, summary);
    const previous = jsonFixture(contract, 'GET', path, { ...summary, nutrition, days: [] });
    await page.route(
        url => url.pathname === path,
        async route => {
            const from = new URL(route.request().url()).searchParams.get('bodyDateFrom');
            await route.fulfill(from === '2025-11-24' ? previous : current);
        },
    );
    await page.goto('/statistics?range=custom&dateFrom=2025-12-01&dateTo=2025-12-07&nutritionTab=protein');
    const panel = page.locator('[data-tour-id="statistics-trend"]');
    const chart = panel.locator('fd-ui-trend-chart');
    const modes = panel.locator('.trend-modes button');
    const columns = chart.locator('.trend__column');
    const gap = columns.nth(priorGrams.indexOf(null));
    const bars = chart.locator('.trend__comparison-bar:visible');
    const overlay = chart.locator('.trend__overlay--comparison');
    const points = chart.locator('.trend__point--comparison');
    await expect(panel.getByRole('checkbox')).toBeEnabled();
    await panel.locator('fd-ui-checkbox label').click();
    await expect(panel.getByRole('checkbox')).toBeChecked();
    await gap.click();
    const comparison = page.locator('.detail__comparison');
    await expect(comparison).toContainText(/Previously — no entries|Ранее — нет записей/u);
    await expect(comparison.locator('.detail__previous-date')).toContainText(/Nov|нояб/iu);
    await expect(comparison.locator('strong')).toHaveCount(0);
    await expect(page.locator('.overview__item').last()).toContainText(/Nov|нояб/iu);
    for (const width of viewports) {
        await page.setViewportSize({ width, height: viewportHeight });
        await verifyTrendNavigationAsync(panel, comparison, width);
        await gap.click();
        await modes.first().click();
        await expect(bars).toHaveCount(week.length - 1);
        await expect(gap.locator('.trend__comparison-bar')).toBeHidden();
        await expect(gap.locator('.trend__bar')).toBeVisible();
        await expect(overlay).toHaveCount(0);
        await expect(points).toHaveCount(0);
        // The previous value is taller on Monday and shorter on Tuesday.
        await expect
            .poll(async () =>
                columns.evaluateAll(items =>
                    items.slice(0, 2).map(item => {
                        const now = item.querySelector('.trend__bar')?.getBoundingClientRect();
                        const prior = item.querySelector('.trend__comparison-bar')?.getBoundingClientRect();
                        if (now === undefined || prior === undefined || prior.width <= now.width) {
                            return 0;
                        }
                        const offset = Math.abs(prior.left + prior.width / 2 - (now.left + now.width / 2));
                        return offset < 1 && Math.abs(prior.bottom - now.bottom) < 1 ? Math.sign(prior.height - now.height) : 0;
                    }),
                ),
            )
            .toEqual([1, -1]);
        await modes.last().click();
        await expect(bars).toHaveCount(0);
        await expect(overlay).toBeVisible();
        await expect(points).toHaveCount(week.length - 1);
        await expect(gap.locator('.trend__point--comparison')).toHaveCount(0);
    }
});

test('statistics keeps an explicit zero on the baseline and includes it in the average goal', async ({ page }) => {
    const session = await installClientAuthApiAsync(page);
    session.authenticated = true;
    const path = '/api/v1/statistics/summary';
    const dailyGoal = 1800;
    const days = summary.days.map((day, index) => ({ ...day, calorieGoal: index === goalGap.index ? 0 : dailyGoal }));
    const response = jsonFixture(contract, 'GET', path, { ...summary, days });
    await page.route(
        url => url.pathname === path,
        async route => route.fulfill(response),
    );
    await page.goto('/statistics?range=custom&dateFrom=2025-12-01&dateTo=2025-12-07&nutritionTab=calories');
    const chart = page.locator('.report fd-ui-trend-chart');
    const day = chart.locator('.trend__column').nth(goalGap.index);
    await day.click();
    // Five tracked days at 1800 and one at zero. The remaining day has no diary entry.
    await expect(page.locator('.overview__item').nth(1).locator('strong')).toHaveText(/1[\s,]?500\s*(?:kcal|ккал)/u);
    await expect(page.locator('.detail__comparison')).toContainText(/(?:Goal|Цель) 0 (?:kcal|ккал)/u);
    await expect(day).toHaveAttribute('aria-label', /(?:Goal|Цель) 0 (?:kcal|ккал)/u);
    await expect(chart.locator('.trend__targets path[stroke]')).toHaveAttribute('d', /V100H/u);
    await expect(page.locator('.selection__reference strong')).toHaveText(/0 (?:kcal|ккал)/u);
});

test('statistics hatches just the share above a nutrient goal and keeps the comparison readable', async ({ page }) => {
    const session = await installClientAuthApiAsync(page);
    session.authenticated = true;
    const path = '/api/v1/statistics/summary';
    const proteinGoal = 120;
    const days = summary.days.map(day => ({ ...day, proteinGoal }));
    const response = jsonFixture(contract, 'GET', path, { ...summary, days });
    await page.route(
        url => url.pathname === path,
        async route => route.fulfill(response),
    );
    await page.goto('/statistics?range=custom&dateFrom=2025-12-01&dateTo=2025-12-07&nutritionTab=protein');
    const item = page.locator('.report [data-nutrient="protein"]');
    await expect(item.locator('.nutrients__percent')).toHaveText('125%');
    await expect(page.locator('.overview__item').nth(1).locator('.overview__note')).toContainText(/\+30 (?:g|г)/u);
    for (const width of viewports) {
        await page.setViewportSize({ width, height: viewportHeight });
        const track = item.locator('.nutrients__track--over');
        await expect(track).toBeVisible();
        const fraction = await track.evaluate(
            node => (node.firstElementChild?.getBoundingClientRect().width ?? 0) / node.getBoundingClientRect().width,
        );
        expect(fraction).toBeCloseTo(proteinGoal / protein);
        expect(await item.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    }
});

test('a narrow monthly chart identifies both months and uses dots for missing days in either mode', async ({ page }) => {
    const session = await installClientAuthApiAsync(page);
    session.authenticated = true;
    const path = '/api/v1/statistics/summary';
    const response = jsonFixture(contract, 'GET', path, summary);
    await page.route(
        url => url.pathname === path,
        async route => route.fulfill(response),
    );
    await page.setViewportSize({ width: mobile, height: viewportHeight });
    await page.goto('/statistics?range=custom&dateFrom=2025-11-27&dateTo=2025-12-27&nutritionTab=protein');
    const chart = page.locator('.report fd-ui-trend-chart');
    const dates = chart.locator('.trend__date');
    await expect(dates.first()).toHaveText(/27\.11|11\/27/u);
    await expect(dates.last()).toHaveText(/27\.12|12\/27/u);
    const missing = chart.locator('.trend__column--missing').first();
    for (const mode of ['first', 'last'] as const) {
        await page.locator('.trend-modes button')[mode]().click();
        await expect(dates.first()).toBeVisible();
        await expect(dates.last()).toBeVisible();
        const marker = await missing.locator('.trend__value').boundingBox();
        expect(marker?.width).toBeGreaterThan(0);
        expect(marker?.width).toBe(marker?.height);
        await missing.press('Enter');
        await expect(missing).toHaveAttribute('aria-pressed', 'true');
        await expect(missing).toHaveAttribute('aria-label', /No entries|Нет записей/iu);
    }
});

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
    const notes = page.locator('.report .overview__note');
    await expect(notes.first()).toHaveText(/^(?:No comparison|Нет сравнения)$/u);
    await expect(notes.nth(1)).toHaveText(/^(?:Daily plan|План на день)$/u);
    await expect(page.locator('.nutrients__delta')).toHaveCount(0);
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
    test(`statistics keeps the axis stable and a single goal line between chart modes at ${width}px`, async ({ page }) => {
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
        const target = chart.locator('.trend__targets path[stroke]');
        const steps = /^M0,[\d.HV]+H100$/u;
        await expect(target).toHaveAttribute('d', steps);
        await toggles.last().click();
        await expect(chart.locator('.trend--line')).toBeVisible();
        await expect(target).toHaveAttribute('d', steps);
        expect(await gapOffsetAsync(chart)).toBeCloseTo(initial);
        await expect(axis).not.toHaveAttribute('data-axis-animated', 'true');
        await toggles.first().click();
        expect(await gapOffsetAsync(chart)).toBeCloseTo(initial);
        await expect(chart.locator('.trend__column--missing .trend__value')).toBeVisible();

        // This day has a meal and a protein goal, but its calorie target was explicitly cleared.
        await chart.locator('.trend__column').nth(goalGap.index).click();
        const comparison = page.locator('.detail__comparison');
        await expect(comparison).toContainText(String(protein));
        const metrics = page.locator('.trend-metrics');
        const noGoal = /^(?:No goal set|Цель не задана)$/u;
        await metrics.getByRole('button', { name: /^(?:Calories|Калории)$/u }).click();
        await expect(target).toHaveAttribute('d', steps);
        await expect(comparison).toHaveText(noGoal);
        await toggles.last().click();
        await expect(chart.locator('.trend--line')).toBeVisible();
        await expect(target).toHaveAttribute('d', steps);
        await expect(comparison).toHaveText(noGoal);
        await toggles.first().click();
        await metrics.getByRole('button', { name: /^(?:Macros|БЖУ)$/u }).click();
        await expect(chart.locator('.trend--line')).toHaveCount(0);
        await expect(target).toHaveAttribute('d', steps);
        await expect(comparison).toHaveText(noGoal);
    });
}

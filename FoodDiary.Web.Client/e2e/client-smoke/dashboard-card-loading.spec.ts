import { expect, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createDashboardSnapshot } from '../support/client-api-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const screens = [
    { width: 390, height: 844, hasTouch: true },
    { width: 820, height: 1180, hasTouch: true },
    { width: 1440, height: 900, hasTouch: false },
];
const dashboardApi = '**/api/v1/dashboard?**';
const moment = '2026-04-19T12:00:00Z';
const plannedHours = 16;
const weekStart = 13;
const previousDayIndex = 5;
const previousTotalMl = 450;
const todayTotalMl = 800;
const initialTip = 'Plan the next meal.';
const refreshedTip = 'Try a new recipe.';
const previousTip = 'Make a shopping list.';
const cardFrame = 'fd-dashboard-block > fd-ui-card > .fd-ui-card';
const busyFrame = `${cardFrame}[aria-busy="true"]`;
const currentSession = {
    id: fixtureUuid('dashboard-loading-session'),
    startedAtUtc: '2026-04-19T11:00:00Z',
    endedAtUtc: null,
    initialPlannedDurationHours: plannedHours,
    plannedDurationHours: plannedHours,
    addedDurationHours: 0,
    durationRevision: 0,
    protocol: 'Fast16Eat8',
    planType: 'Intermittent',
    occurrenceKind: 'FastingWindow',
    isCompleted: false,
    status: 'Active',
    symptoms: [],
    checkIns: [],
};
const ratings = { hungerLevel: 1, energyLevel: 4, moodLevel: 5, symptoms: [] };
const savedSession = {
    ...currentSession,
    ...ratings,
    checkInAtUtc: moment,
    checkIns: [{ ...ratings, id: fixtureUuid('dashboard-loading-check-in'), checkedInAtUtc: moment, notes: null }],
};

test.use({ serviceWorkers: 'block', timezoneId: 'UTC', locale: 'en-US', reducedMotion: 'reduce' });

function snapshot(tip: string, session: typeof currentSession | typeof savedSession | null): object {
    const previous = session === null;
    const date = previous ? '2026-04-18T00:00:00Z' : '2026-04-19T00:00:00Z';
    return {
        ...createDashboardSnapshot(),
        date,
        dateTo: date,
        currentFastingSession: session,
        advice: { id: fixtureUuid(tip), locale: 'en', value: tip, weight: 1 },
        hydration: { dateUtc: date, goalMl: 2200, totalMl: previous ? previousTotalMl : todayTotalMl },
        weeklyCalories: Array.from({ length: 7 }, (_, index) => ({
            date: `2026-04-${weekStart + index - Number(previous)}T00:00:00Z`,
            calories: 820,
            proteins: 60,
            fats: 28,
            carbs: 82,
            fiber: 14,
        })),
    };
}

async function holdSnapshotAsync(page: Page, response: object): Promise<() => void> {
    const fixture = jsonFixture(contract, 'GET', '/api/v1/dashboard', response);
    let release!: () => void;
    const pending = new Promise<void>(resolve => {
        release = resolve;
    });
    await page.route(
        dashboardApi,
        async route => {
            await pending;
            await route.fulfill(fixture);
        },
        { times: 1 },
    );
    return release;
}

async function expectWidthAsync(page: Page): Promise<void> {
    await page.evaluate(async () => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    expect(await page.locator('.dashboard__grid').evaluate(grid => grid.scrollWidth - grid.clientWidth)).toBeLessThanOrEqual(0);
}

async function expectSkeletonsAsync(page: Page): Promise<void> {
    const group = page.locator('fd-page-skeleton[role="status"]');
    await expect(group).toHaveCount(1);
    await expect(group.locator('fd-ui-loader')).toHaveCount(0);
    const content = group.locator(`${busyFrame} > .fd-ui-card__content[inert][aria-hidden="true"]`);
    for (const kind of ['summary', 'hydration', 'meals', 'advice']) {
        await expect(content.locator(`[data-skeleton="${kind}"] .fd-skeleton`).first()).toBeVisible();
    }
    await expectWidthAsync(page);
}

async function openDashboardAsync(page: Page, uiStyle: 'modern' | 'classic'): Promise<void> {
    await page.clock.setFixedTime(new Date(moment));
    const user = userFixture({ uiStyle, language: 'en', timeZoneId: 'UTC', dashboardLayout: { setupHintDismissed: true } });
    const auth = await installClientAuthApiAsync(page, user);
    auth.authenticated = true;
    const release = await holdSnapshotAsync(page, snapshot(initialTip, currentSession));
    try {
        await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
        await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
        await expectSkeletonsAsync(page);
        await expect(page.locator('fd-dashboard-quick-add').getByRole('textbox')).toBeEditable();
    } finally {
        release();
    }
    await expect(page.locator('.daily-advice-card__text')).toHaveText(initialTip);
    await expect(page.locator(busyFrame)).toHaveCount(0);
}

async function startCheckInAsync(page: Page): Promise<void> {
    await page.route('**/api/v1/fasting/current/check-in?**', async route => {
        await route.fulfill(jsonFixture(contract, 'PUT', route.request().url(), savedSession));
    });
    const card = page.locator('fd-dashboard-fasting-card');
    await card.locator('.dashboard-fasting-card__check-in').click();
    for (const [name, choice] of [
        ['Hunger', '1 — Not hungry'],
        ['Energy', '4 — Good'],
        ['Mood', '5 — Great'],
    ] as const) {
        await card.getByRole('radiogroup', { name }).getByRole('radio', { name: choice, exact: true }).click();
    }
    await card.getByRole('button', { name: 'Save', exact: true }).click();
}

async function checkSameDayRefreshAsync(page: Page): Promise<void> {
    const grid = page.locator('.dashboard__grid');
    await grid.locator('.hydration-card__custom-action button').click();
    const amount = grid.locator('#hydration-portion-ml');
    await amount.fill('375');
    const timer = grid.locator('.dashboard-fasting-card__timer');
    const release = await holdSnapshotAsync(page, snapshot(refreshedTip, savedSession));
    try {
        await startCheckInAsync(page);
        await expect(grid.locator('fd-ui-loader [role="status"]')).toHaveCount(1);
        const indicator = grid.locator('fd-ui-loader');
        await expect(indicator).toBeVisible();
        await expect(indicator).toHaveCSS('pointer-events', 'none');
        const layer = await indicator.evaluate(element => Number(getComputedStyle(element).zIndex));
        const cardLayer = await grid
            .locator('fd-dashboard-block')
            .first()
            .evaluate(element => Number(getComputedStyle(element).zIndex));
        expect(layer).toBeGreaterThan(cardLayer);
        await expect(grid.locator('[data-skeleton]')).toHaveCount(0);
        await expect(grid.locator(busyFrame).locator('.daily-advice-card__text')).toHaveText(initialTip);
        await expect(grid.locator(`${busyFrame} > .fd-ui-card__content[inert]`)).toHaveCount(0);
        await expect(amount).toBeEditable();
        await expect(amount).toHaveValue('375');
        await expect(timer).toContainText('15:00:00');
        await timer.click();
        await expect(timer).toContainText('01:00:00');
        await expect(timer).toBeFocused();
        await expectWidthAsync(page);
    } finally {
        release();
    }
    await expect(grid.locator('.daily-advice-card__text')).toHaveText(refreshedTip);
    await expect(grid.locator('fd-ui-loader')).toHaveCount(0);
    await expect(grid.locator(busyFrame)).toHaveCount(0);
    await expect(timer).toBeFocused();
    await expect(timer).toContainText('01:00:00');
    await expect(amount).toHaveValue('375');
}

async function changeDayAsync(page: Page): Promise<void> {
    const chart = page.locator('fd-nutrition-weekly-trend-card');
    await chart.locator('.trend__column').nth(previousDayIndex).click();
    const release = await holdSnapshotAsync(page, snapshot(previousTip, null));
    try {
        await chart.locator('.nutrition-trend__open-day').click();
        await expect(page).toHaveURL(/date=2026-04-18/u);
        await expectSkeletonsAsync(page);
        await expect(page.getByText(refreshedTip)).toHaveCount(0);
        await expect(page.locator('#hydration-portion-ml, .dashboard-fasting-card__timer')).toHaveCount(0);
    } finally {
        release();
    }
    await expect(page.locator('.daily-advice-card__text')).toHaveText(previousTip);
    await expect(page.locator('.hydration-card__total')).toHaveText(String(previousTotalMl));
    await expect(page.locator(busyFrame)).toHaveCount(0);
    await expectWidthAsync(page);
}

for (const { width, height, hasTouch } of screens) {
    test.describe(`dashboard card loading at ${width}px`, () => {
        test.use({ hasTouch, viewport: { width, height } });
        for (const uiStyle of ['modern', 'classic'] as const) {
            test(`keeps the ${uiStyle} draft and focus on refresh and clears the previous day`, async ({ page }) => {
                await openDashboardAsync(page, uiStyle);
                await checkSameDayRefreshAsync(page);
                await changeDayAsync(page);
                await page.locator('[data-tour-id="dashboard-layout-settings"] button').click();
                const hydration = page.locator('[data-tour-id="dashboard-hydration"]');
                await expect(hydration).toHaveAttribute('aria-pressed', 'true');
                await expect(hydration.getByRole('button')).toHaveCount(0);
                await hydration.press('Space');
                await expect(hydration).toHaveAttribute('aria-pressed', 'false');
                await expect(hydration).toBeFocused();
            });
        }
    });
}

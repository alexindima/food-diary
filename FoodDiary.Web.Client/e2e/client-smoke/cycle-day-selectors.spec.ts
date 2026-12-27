import { expect, type Locator, type Page, type Route, test } from '@playwright/test';

import type { CyclePredictionsHttpResponse } from '../../src/app/shared/api/sdk/generated/model/cycle-predictions-http-response';
import type { CycleSymptomEntryHttpResponse } from '../../src/app/shared/api/sdk/generated/model/cycle-symptom-entry-http-response';
import type { MenstrualEpisodeHttpResponse } from '../../src/app/shared/api/sdk/generated/model/menstrual-episode-http-response';
import { FIXTURE_USER_ID, userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const desktopWidth = 1440;
const mobileWidth = 390;
const compactWidth = 320;
const symptomCount = 12;
const cardCount = 4;
const startsForOneCycle = 2;
const historyPreviewLimit = 3;
const symptomPreviewLimit = 3;
const painCategory = 0;
const energyCategory = 2;
const cravingCategory = 5;
const mild = 3;
const moderate = 6;
const cycleProfileId = fixtureUuid('cycle-selector-check');
const wellbeingTitle = 'Самочувствие';
const logWellbeing = 'Самочувствие сегодня';
const periodStart = 'Начало месячных';
const editEntry = 'Изменить запись';
const currentCycleRoute = '**/api/v1/cycles/current';
const nutritionSummaryRoute = /\/api\/v1\/cycles\/current\/nutrition-summary\?/u;
const serviceUnavailable = 503;
const cycleLoadTimeout = 15_000;

function symptom(date: string, category: number, intensity: number): CycleSymptomEntryHttpResponse {
    return {
        id: fixtureUuid(`cycle-symptom-${date}-${category}`),
        cycleProfileId,
        date: `${date}T00:00:00Z`,
        category,
        intensity,
        tags: [],
    };
}

function episode(start: string, end: string): MenstrualEpisodeHttpResponse {
    return {
        id: fixtureUuid(`cycle-period-${start}`),
        cycleProfileId,
        startDate: `${start}T00:00:00Z`,
        endDate: `${end}T00:00:00Z`,
        status: 1,
        excludedFromPredictions: false,
    };
}

const profile = {
    id: cycleProfileId,
    userId: FIXTURE_USER_ID,
    mode: 0,
    confidence: 0,
    trackingStartDate: '2026-01-01T00:00:00Z',
    averageCycleLength: 28,
    averagePeriodLength: 5,
    lutealLength: 14,
    isRegular: true,
    isOnboardingComplete: true,
    showFertilityEstimates: false,
    discreetNotifications: false,
    goal: 0,
    reproductiveState: 0,
    hideFromDashboard: false,
    bleedingEntries: [],
    symptoms: [symptom('2026-12-24', cravingCategory, mild)],
    factors: [],
    fertilitySignals: [],
};

async function failCycleReadAsync(route: Route): Promise<void> {
    await route.fulfill({ status: serviceUnavailable, json: {} });
}

async function cardHeightsAsync(page: Page): Promise<number[]> {
    const cards = page.locator('fd-cycle-journal-hero, fd-cycle-calendar-card, fd-cycle-observations-card, fd-cycle-history-card');
    await expect(cards).toHaveCount(cardCount);
    await page.evaluate(async () => {
        await document.fonts.ready;
    });
    return cards.evaluateAll(items => items.map(item => Math.round(item.getBoundingClientRect().height)));
}

async function checkJournalLayoutAsync(page: Page, width: number): Promise<number[]> {
    const journal = page.locator('.cycle-tracking__journal');
    await expect(journal.locator('fd-cycle-history-card')).toBeVisible();
    const heights = await cardHeightsAsync(page);
    expect(await journal.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    const bounds = (element: Element): Pick<DOMRect, 'top' | 'bottom' | 'left' | 'right' | 'height'> => {
        const { top, bottom, left, right, height } = element.getBoundingClientRect();
        return { top, bottom, left, right, height };
    };
    const calendar = await journal.locator('fd-cycle-calendar-card').evaluate(bounds);
    const observations = await journal.locator('fd-cycle-observations-card').evaluate(bounds);
    const history = await journal.locator('fd-cycle-history-card').evaluate(bounds);
    expect(history.top).toBeGreaterThan(observations.bottom);
    expect(history.left).toBeCloseTo(observations.left, 0);
    expect(history.right).toBeCloseTo(observations.right, 0);
    if (width === desktopWidth) {
        expect(observations.left).toBeGreaterThan(calendar.right);
        expect(observations.top).toBeCloseTo(calendar.top, 0);
        expect(history.bottom).toBeCloseTo(calendar.bottom, 0);
    } else {
        expect(observations.top).toBeGreaterThan(calendar.bottom);
        expect(observations.left).toBeCloseTo(calendar.left, 0);
    }
    return heights;
}

async function expectActionFooterAsync(dialog: Locator): Promise<void> {
    const footer = dialog.locator('.fd-ui-dialog__footer');
    await expect(footer).toBeVisible();
    const buttons = footer.getByRole('button');
    await expect(buttons.last()).toBeInViewport({ ratio: 1 });
    const metrics = await footer.evaluate(element => {
        const actions = [...element.querySelectorAll('button')].filter(button => button.getClientRects().length > 0);
        const confirm = actions.at(-1);
        if (confirm === undefined) {
            throw new Error('Missing dialog action');
        }
        const style = getComputedStyle(element);
        return {
            border: Number.parseFloat(style.borderTopWidth),
            inset: Math.abs(element.getBoundingClientRect().right - confirm.getBoundingClientRect().right),
            overflow: element.scrollWidth - element.clientWidth,
        };
    });
    expect(metrics.border).toBeGreaterThan(0);
    expect(metrics.inset).toBeLessThanOrEqual(1);
    expect(metrics.overflow).toBe(0);
}

test.use({ timezoneId: 'UTC' });

test.beforeEach(async ({ page }) => {
    // The profile is already on the 26th while the device still shows the 25th.
    await page.clock.setFixedTime(new Date('2026-12-25T22:30:00Z'));
    await page.addInitScript(() => {
        localStorage.setItem('fd_language', 'ru');
    });
    const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru', theme: 'ocean', timeZoneId: 'Europe/Moscow' }));
    session.authenticated = true;
    await page.route(currentCycleRoute, async route => route.fulfill(jsonFixture(contract, 'GET', route.request().url(), profile)));
    await page.route(nutritionSummaryRoute, async route => route.fulfill({ status: 204 }));
});

test('closing unchanged history releases the editor for the last day of the period', async ({ page }) => {
    const openPeriod = { ...episode('2026-12-24', '2026-12-24'), endDate: null };
    await page.route(currentCycleRoute, async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), { ...profile, menstrualEpisodes: [openPeriod] })),
    );
    await page.goto('/cycle-tracking');
    await page.getByRole('button', { name: 'Все даты' }).click();
    await page.getByRole('button', { name: 'Изменить даты' }).click();
    await expect(page.locator('.episode-form')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('fd-cycle-episode-history')).toHaveCount(0);
    await page.getByRole('button', { name: 'Последний день месячных' }).click();
    await expect(page.getByRole('button', { name: 'Сохранить дату' })).toBeEnabled();
});

test('protects changed wellbeing notes and dismisses a reverted draft without a prompt', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: compactWidth, height: 640 });
    await page.goto('/cycle-tracking');
    await page.getByRole('button', { name: logWellbeing }).click();
    const editor = page.locator('fd-cycle-day-editor-dialog');
    const notes = editor.locator('textarea');
    await notes.fill('Заметка');
    await page.keyboard.press('Escape');
    const confirm = page.locator('fd-ui-confirm-dialog');
    await expect(confirm).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('cycle-discard.png') });
    await confirm.getByRole('button', { name: 'Вернуться' }).click();
    await expect(notes).toHaveValue('Заметка');
    await notes.clear();
    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
});

test('keeps changes to period dates until the user agrees to edit another row', async ({ page }) => {
    const menstrualEpisodes = [episode('2026-12-20', '2026-12-23'), episode('2026-11-20', '2026-11-23')];
    await page.route(currentCycleRoute, async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), { ...profile, menstrualEpisodes })),
    );
    await page.goto('/cycle-tracking');
    await page.getByRole('button', { name: 'Все даты' }).click();
    const rows = page.locator('fd-cycle-episode-history .episode');
    const edit = { name: 'Изменить даты' };
    await rows.first().getByRole('button', edit).click();
    await rows.first().getByRole('button', { name: 'Очистить дату окончания менструации' }).click();
    await rows.last().getByRole('button', edit).click();
    const confirm = page.locator('fd-ui-confirm-dialog');
    await confirm.getByRole('button', { name: 'Вернуться' }).click();
    await expect(rows.first().locator('input').last()).toHaveValue('');
    await rows.last().getByRole('button', edit).click();
    await confirm.getByRole('button', { name: 'Не сохранять' }).click();
    await expect(rows.last().locator('input').first()).toHaveValue('20.11.2026');
});

test('shows the refreshed nutrition comparison immediately after correcting period dates', async ({ page }) => {
    const recent = episode('2026-12-19', '2026-12-21');
    const data = {
        ...profile,
        consents: [{ purpose: 2, isActive: true, id: fixtureUuid('nutrition-consent'), grantedAtUtc: profile.trackingStartDate }],
        menstrualEpisodes: [recent, episode('2026-11-20', '2026-11-24')],
    };
    let saved = false;
    let reads = 0;
    await page.route(currentCycleRoute, async route => route.fulfill(jsonFixture(contract, 'GET', route.request().url(), data)));
    await page.route(nutritionSummaryRoute, async route => {
        reads++;
        await route.fulfill(
            jsonFixture(contract, 'GET', route.request().url(), {
                dateFrom: profile.trackingStartDate,
                dateTo: '2026-12-26T00:00:00Z',
                loggedCycleDays: 12,
                daysWithMeals: 11,
                bleedingDays: 8,
                averageCaloriesOnBleedingDays: 0,
                averageCaloriesOnNonBleedingCycleDays: 0,
                averageFiberOnBleedingDays: 0,
                averageFiberOnNonBleedingCycleDays: 0,
                averagePainImpactOnDaysWithMeals: 0,
                hasEnoughNutritionData: false,
                consentRequired: false,
                completedCyclesAnalyzed: 1,
                comparableCycles: saved ? 0 : 1,
            }),
        );
    });
    await page.route('**/api/v1/cycles/*/menstrual-episodes/*', async route => {
        saved = true;
        await route.fulfill(
            jsonFixture(contract, 'PUT', route.request().url(), {
                ...data,
                menstrualEpisodes: [{ ...recent, endDate: null }, episode('2026-11-20', '2026-11-24')],
            }),
        );
    });
    await page.goto('/cycle-tracking');
    const nutrition = page.getByRole('button', { name: 'Питание и цикл' });
    const summary = page.locator('fd-cycle-nutrition-summary-card');
    await nutrition.click();
    await expect(summary).toContainText('1 из 3');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Все даты' }).click();
    await page.getByRole('button', { name: 'Изменить даты' }).first().click();
    const form = page.locator('.episode-form');
    await form.getByRole('button', { name: 'Очистить дату окончания менструации' }).click();
    await form.getByRole('button', { name: 'Сохранить даты' }).click();
    await expect(form).toHaveCount(0);
    await page.keyboard.press('Escape');
    await nutrition.click();
    await expect(summary).toContainText('0 из 3');
    expect(reads).toBe(2);
});

test('cycle symptom severity uses the same controls as bleeding type', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: desktopWidth, height: 900 });
    await page.goto('/cycle-tracking');
    await page.getByRole('button', { name: logWellbeing }).click();
    const dialog = page.getByRole('dialog', { name: wellbeingTitle });
    await dialog.getByRole('button', { name: 'Изменения аппетита', exact: true }).click();
    const severity = dialog.locator('[data-symptom="appetite"]').getByRole('button', { name: 'Умеренно' });
    const bleeding = dialog.locator('.cycle-day-editor__bleeding').getByRole('button').first();
    await expect(severity).toBeVisible();
    const metrics = (element: Element): { height: string; padding: string } => {
        const style = getComputedStyle(element);
        return { height: style.minHeight, padding: style.padding };
    };
    expect(await severity.evaluate(metrics), 'Appetite severity spacing differs from bleeding type').toEqual(
        await bleeding.evaluate(metrics),
    );
    await severity.click();
    await expect(severity).toHaveAttribute('aria-pressed', 'true');
    await dialog.screenshot({ path: testInfo.outputPath('cycle-day-selectors.png') });
});

test('marked period dates alone do not count as wellbeing entries', async ({ page }, testInfo) => {
    await page.route(currentCycleRoute, async route => {
        await route.fulfill(
            jsonFixture(contract, 'GET', route.request().url(), {
                ...profile,
                symptoms: [],
                menstrualEpisodes: [episode('2026-12-21', '2026-12-24')],
            }),
        );
    });
    await page.goto('/cycle-tracking');
    const observations = page.locator('fd-cycle-observations-card');
    await expect(observations.locator('.week-empty')).toBeVisible();
    await expect(observations.locator('.nutrition')).toBeHidden();
    await page.locator('fd-cycle-calendar-card [data-date="2026-12-23"]').click();
    const dialog = page.getByRole('dialog', { name: wellbeingTitle });
    await expect(dialog.locator('fd-ui-date-input input')).toHaveValue('23.12.2026');
    await expect(dialog.getByText(/Менструация отмечена за/u)).toBeVisible();
    await expect(dialog.getByRole('button', { name: periodStart })).toBeHidden();
    await expect(dialog.locator('.cycle-day-editor__symptom-picker [aria-pressed="true"]')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Отмена' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(observations.locator('.week-empty')).toBeVisible();
    await page.locator('.cycle-tracking__primary-grid').screenshot({ path: testInfo.outputPath('cycle-week-empty.png') });
});

test('saves wellbeing on the selected date and switches from dated entries to weekly frequency', async ({ page }, testInfo) => {
    const symptoms = [...profile.symptoms, symptom('2026-12-22', painCategory, mild)];
    await page.route(currentCycleRoute, async route => {
        await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), { ...profile, symptoms }));
    });
    const date = '2026-12-25';
    const saveRoute = `**/api/v1/cycles/${cycleProfileId}/days`;
    await page.route(saveRoute, async route => {
        const request = route.request();
        expect(request.method()).toBe('PUT');
        expect(request.postDataJSON()).toMatchObject({ date, symptoms: [{ category: painCategory, intensity: moderate }] });
        const pain = symptom(date, painCategory, moderate);
        symptoms.push(pain);
        await route.fulfill(
            jsonFixture(contract, 'PUT', request.url(), { cycleProfileId, date: pain.date, bleedingEntries: [], symptoms: [pain] }),
        );
    });
    await page.goto('/cycle-tracking');
    const observations = page.locator('fd-cycle-observations-card');
    const dialog = page.getByRole('dialog', { name: wellbeingTitle });
    const dateInput = dialog.locator('fd-ui-date-input input');
    const entries = observations.locator('.observation-day button');
    await expect(entries).toHaveCount(2);
    const heights = await cardHeightsAsync(page);
    await expect(entries.first()).toContainText('Тяга к еде');
    await page.locator('.cycle-tracking__primary-grid').screenshot({ path: testInfo.outputPath('cycle-week-few.png') });
    await entries.first().click();
    await expect(dateInput).toHaveValue('24.12.2026');
    await expect(dialog.getByRole('button', { name: 'Тяга к еде', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    const selectedDay = page.locator(`fd-cycle-calendar-card [data-date="${date}"]`);
    await selectedDay.click();
    await expect(dateInput).toHaveValue('25.12.2026');
    await dialog.getByRole('button', { name: 'Боль', exact: true }).click();
    const painSeverity = dialog.locator('[data-symptom="pain"]').getByRole('button', { name: 'Умеренно' });
    await painSeverity.click();
    await dialog.getByRole('button', { name: periodStart }).click();
    const period = page.getByRole('dialog', { name: periodStart });
    await expect(period.locator('fd-ui-date-input input')).toHaveValue('25.12.2026');
    await expectActionFooterAsync(period);
    await period.getByRole('button', { name: 'Отмена' }).click();
    await expect(period).toHaveCount(0);
    await expect(painSeverity).toHaveAttribute('aria-pressed', 'true');
    const saved = page.waitForResponse(saveRoute);
    await dialog.getByRole('button', { name: /^Сохранить/u }).click();
    await saved;
    await expect(dialog).toHaveCount(0);
    await expect(entries).toHaveCount(0);
    await expect(observations.locator('.symptom .frequency-track')).toHaveCount(2);
    await expect(observations.locator('.symptom').filter({ hasText: 'Боль' })).toContainText('2 из 3');
    expect(await cardHeightsAsync(page)).toEqual(heights);
    await page.locator('.cycle-tracking__primary-grid').screenshot({ path: testInfo.outputPath('cycle-week-frequency.png') });
    await selectedDay.click();
    await expect(dateInput).toHaveValue('25.12.2026');
    await expect(painSeverity).toHaveAttribute('aria-pressed', 'true');
});

for (const width of [desktopWidth, mobileWidth, compactWidth]) {
    test.describe(`cycle load errors at ${width}px`, () => {
        test.use({ viewport: { width, height: 900 }, hasTouch: width !== desktopWidth });
        test('retries a failed cycle load from a single toast without showing setup', async ({ page }, testInfo) => {
            await page.route(currentCycleRoute, failCycleReadAsync);
            await page.goto('/cycle-tracking');

            const toast = page.locator('fd-ui-toast-item:not(.is-leaving)');
            const retry = toast.getByRole('button', { name: 'Повторить' });
            await expect(toast).toHaveCount(1, { timeout: cycleLoadTimeout });
            await expect(toast).toBeVisible();
            await expect(toast).toContainText(/Не удалось загрузить (?:данные цикла|цикл)/u);
            await expect(retry).toBeInViewport({ ratio: 1, timeout: cycleLoadTimeout });
            const body = page.locator('fd-cycle-tracking-page fd-page-body');
            await expect(body.locator('fd-ui-inline-alert:visible')).toHaveCount(0);
            await expect(body.locator('[data-tour-id="cycle-tracking-setup"]')).toBeHidden();
            await page.screenshot({ path: testInfo.outputPath('cycle-load-toast.png') });

            await page.unroute(currentCycleRoute, failCycleReadAsync);
            const nutrition = page.waitForResponse(nutritionSummaryRoute);
            await retry.click();
            await nutrition;
            await expect(body.locator('fd-cycle-journal-hero')).toBeVisible();
            await expect(toast).toHaveCount(0);
        });

        test('allows a retry in the journal without clearing the day twice', async ({ page }, testInfo) => {
            const noContent = 204;
            let deletes = 0;
            await page.route('**/api/v1/cycles/*/days*', async route => {
                expect(route.request().method()).toBe('DELETE');
                deletes++;
                await route.fulfill({ status: noContent });
            });
            await page.goto('/cycle-tracking');
            await page.locator('fd-cycle-observations-card').getByRole('button', { name: 'Журнал' }).click();
            const journal = page.locator('fd-cycle-journal-dialog');
            await page.route(currentCycleRoute, failCycleReadAsync);
            await journal.getByRole('button', { name: 'Очистить день' }).click();
            await page.locator('fd-ui-confirm-dialog').getByRole('button', { name: 'Очистить день' }).click();

            const toast = journal.locator('fd-ui-toast-item:not(.is-leaving)');
            const retry = toast.getByRole('button', { name: 'Повторить' });
            await expect(retry).toBeInViewport({ ratio: 1, timeout: cycleLoadTimeout });
            await expect(page.locator('fd-ui-toast-item:not(.is-leaving)')).toHaveCount(1);
            if (width !== desktopWidth) {
                const bottom = await toast.evaluate(element => element.getBoundingClientRect().bottom);
                const top = await journal.locator('fd-ui-dialog').evaluate(element => element.getBoundingClientRect().top);
                expect(bottom).toBeLessThan(top);
            }
            await page.screenshot({ path: testInfo.outputPath('cycle-journal-toast.png') });
            const reload = page.waitForResponse(currentCycleRoute);
            await page.unroute(currentCycleRoute, failCycleReadAsync);
            const nutrition = page.waitForResponse(nutritionSummaryRoute);
            await retry.click();
            await nutrition;
            const response = await reload;
            expect(response.ok()).toBe(true);
            await expect(toast).toHaveCount(0);
            await expect(journal).toBeVisible();
            expect(deletes).toBe(1);
        });
    });

    test.describe(`cycle history at ${width}px`, () => {
        test.use({ viewport: { width, height: 900 }, hasTouch: width !== desktopWidth });
        test('keeps all cards stable when observations and cycle history fill up', async ({ page }, testInfo) => {
            await page.setViewportSize({ width, height: 1500 });
            const empty = { ...profile, symptoms: [], menstrualEpisodes: [] };
            const full = {
                ...profile,
                predictions: {
                    nextPeriodStartFrom: '2026-12-29T00:00:00Z',
                    nextPeriodStartTo: '2027-01-02T00:00:00Z',
                    completedCycleCount: 4,
                    confidence: 'Moderate',
                    rationale: '',
                },
                symptoms: [
                    ...profile.symptoms,
                    symptom('2026-12-21', painCategory, mild),
                    symptom('2026-12-22', energyCategory, moderate),
                    symptom('2026-12-23', cravingCategory, mild),
                    symptom('2026-12-26', painCategory, moderate),
                ],
                menstrualEpisodes: [
                    episode('2026-08-25', '2026-08-29'),
                    episode('2026-09-23', '2026-09-26'),
                    episode('2026-10-21', '2026-10-25'),
                    episode('2026-11-19', '2026-11-23'),
                    episode('2026-12-17', '2026-12-20'),
                ],
            };
            let current: typeof profile & {
                menstrualEpisodes: MenstrualEpisodeHttpResponse[];
                predictions?: CyclePredictionsHttpResponse;
            } = empty;
            await page.route(currentCycleRoute, async route => {
                await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), current));
            });
            const journal = page.locator('.cycle-tracking__journal');
            const observations = journal.locator('fd-cycle-observations-card');
            const history = journal.locator('fd-cycle-history-card');
            await page.goto('/cycle-tracking');
            await expect(observations.locator('.week-empty')).toBeVisible();
            await expect(history.getByText('Пока нет завершённых циклов')).toBeVisible();
            const heights = await checkJournalLayoutAsync(page, width);
            await journal.screenshot({ path: testInfo.outputPath('cycle-layout-empty.png') });

            current = { ...profile, menstrualEpisodes: full.menstrualEpisodes.slice(-startsForOneCycle) };
            await page.reload();
            await expect(observations.locator('.observation-day')).toHaveCount(1);
            await expect(history.locator('.history-row')).toHaveCount(1);
            await expect(history.locator('.next-cycle')).toBeVisible();
            expect(await checkJournalLayoutAsync(page, width)).toEqual(heights);
            await journal.screenshot({ path: testInfo.outputPath('cycle-layout-sparse.png') });

            current = full;
            await page.reload();
            await expect(journal.locator('fd-cycle-journal-hero')).toContainText('29 декабря – 2 января');
            await expect(observations.locator('.symptom .frequency-track')).toHaveCount(symptomPreviewLimit);
            await expect(history.locator('.history-row')).toHaveCount(historyPreviewLimit);
            await expect(history.locator('.next-cycle')).toBeHidden();
            expect(await checkJournalLayoutAsync(page, width)).toEqual(heights);
            await journal.screenshot({ path: testInfo.outputPath('cycle-layout-full.png') });
            await journal.locator('fd-cycle-journal-hero').getByRole('button', { name: logWellbeing }).click();
            const editor = page.getByRole('dialog', { name: wellbeingTitle });
            await expect(editor.locator('fd-ui-date-input input')).toHaveValue('Сегодня');
            await expect(editor.locator('[data-symptom="pain"]').getByRole('button', { name: 'Умеренно' })).toHaveAttribute(
                'aria-pressed',
                'true',
            );
        });
    });

    test.describe(`cycle wellbeing at ${width}px`, () => {
        test.use({ viewport: { width, height: 900 }, hasTouch: width !== desktopWidth });
        test('opens wellbeing and exposes intensity only for selected symptoms', async ({ page }, testInfo) => {
            const errors: string[] = [];
            page.on('pageerror', error => errors.push(error.name));
            await page.goto('/cycle-tracking');
            const hero = page.locator('fd-cycle-journal-hero');
            const dialog = page.getByRole('dialog', { name: wellbeingTitle });
            const panel = dialog.locator('fd-ui-dialog');
            const save = panel.locator('footer').getByRole('button', { name: 'Сохранить', exact: true });

            const open = hero.getByRole('button', { name: logWellbeing });
            await expect(open).toBeVisible();
            await expect(
                page.locator('.cycle-tracking__journal').getByRole('button', { name: /^(Тяга к еде|Усталость|Боль|Ещё)$/u }),
            ).toHaveCount(0);
            await open.click();
            await expect(panel.locator('fd-ui-date-input input')).toHaveValue('Сегодня');
            const chips = panel.locator('.cycle-day-editor__symptom-picker');
            await expect(chips.getByRole('button')).toHaveCount(symptomCount);
            await expect(panel.locator('.cycle-day-editor__intensities [data-symptom]')).toHaveCount(0);
            await expect(save).toBeInViewport({ ratio: 1 });
            const body = panel.locator('.fd-ui-dialog__body');
            expect(await body.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
            await page.screenshot({ path: testInfo.outputPath('cycle-day-dialog.png') });
            if (width === desktopWidth) {
                const center = await panel.evaluate(element => {
                    const bounds = element.getBoundingClientRect();
                    return bounds.x + bounds.width / 2;
                });
                expect(center).toBeCloseTo(width / 2, 0);
            }
            await page.keyboard.press('Escape');
            await expect(dialog).toHaveCount(0);

            await expect(open).toBeFocused();
            const craving = chips.getByRole('button', { name: 'Тяга к еде', exact: true });
            await page.locator('fd-cycle-calendar-card [data-date="2026-12-24"]').click();
            await expect(panel.locator('fd-ui-date-input input')).toHaveValue('24.12.2026');
            await expect(craving).toHaveAttribute('aria-pressed', 'true');
            await panel.getByRole('button', { name: 'Отмена' }).click();
            await expect(dialog).toHaveCount(0);
            await open.click();
            await expect(panel.locator('fd-ui-date-input input')).toHaveValue('Сегодня');
            await expect(craving).toHaveAttribute('aria-pressed', 'false');
            await craving.click();
            const severity = panel.locator('[data-symptom="craving"]').getByRole('button', { name: 'Умеренно' });
            await expect(severity).toBeVisible();
            await craving.click();
            await expect(severity).toHaveCount(0);
            await expect(save).toBeInViewport({ ratio: 1 });
            await panel.getByRole('button', { name: 'Отмена' }).click();
            await expect(dialog).toHaveCount(0);
            expect(errors).toEqual([]);
        });
    });

    test.describe(`cycle setup at ${width}px`, () => {
        test.use({ viewport: { width, height: 900 }, hasTouch: width !== desktopWidth });
        test('validates preferences before consent and creates one journal from both steps', async ({ page }, testInfo) => {
            await page.route(currentCycleRoute, async route => route.fulfill({ status: 204 }));
            const createRoute = '**/api/v1/cycles';
            const created = { ...profile, averageCycleLength: 30, hideFromDashboard: true, trackingStartDate: '2026-12-26T00:00:00Z' };
            let creates = 0;
            await page.route(createRoute, async route => {
                creates += 1;
                const request = route.request();
                expect(request.method()).toBe('POST');
                expect(request.postDataJSON()).toMatchObject({
                    trackingStartDate: '2026-12-26',
                    averageCycleLength: created.averageCycleLength,
                    averagePeriodLength: created.averagePeriodLength,
                    lutealLength: created.lutealLength,
                    isRegular: true,
                    hideFromDashboard: true,
                    cycleTrackingConsentGranted: true,
                    nutritionInsightsConsentGranted: true,
                    fertilitySignalsConsentGranted: false,
                });
                await route.fulfill(jsonFixture(contract, 'POST', request.url(), created));
            });
            await page.goto('/cycle-tracking');
            const setup = page.locator('fd-cycle-setup');
            const next = setup.getByRole('button', { name: 'Далее', exact: true });
            const regular = setup.getByRole('switch', { name: 'Цикл регулярный' });
            const visible = setup.getByRole('switch', { name: 'Показывать на главном экране' });
            const lengths = setup.getByRole('button', { name: /Средняя длительность/u });
            const duration = setup.getByRole('spinbutton', { name: 'Цикл, дней' });
            await expect(setup.getByRole('heading', { name: 'Настройка цикла', level: 1 })).toBeVisible();
            await expect(setup.locator('fd-ui-date-input input')).toHaveValue('Сегодня, 26 декабря');
            await expect(regular).toHaveAttribute('aria-checked', 'false');
            await expect(visible).toHaveAttribute('aria-checked', 'true');
            await expect(lengths).toHaveAttribute('aria-expanded', 'false');
            await expect(setup.getByRole('checkbox')).toHaveCount(0);
            expect(await setup.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
            await setup.screenshot({ path: testInfo.outputPath('cycle-setup-preferences.png') });
            await regular.click();
            await visible.click();
            await lengths.click();
            await duration.fill('7');
            await next.click();
            await expect(duration).toBeFocused();
            await expect(duration).toHaveAttribute('aria-invalid', 'true');
            await duration.fill(String(created.averageCycleLength));
            await next.click();
            const start = setup.getByRole('button', { name: 'Начать отслеживание' });
            const tracking = setup.getByRole('checkbox', { name: /^Цикл и самочувствие/u });
            const nutrition = setup.getByRole('checkbox', { name: /^Сравнение с питанием/u });
            await expect(tracking).not.toBeChecked();
            await expect(nutrition).not.toBeChecked();
            expect(await setup.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
            await setup.screenshot({ path: testInfo.outputPath('cycle-setup-consents.png') });
            await start.click();
            await expect(tracking).toBeFocused();
            await expect(setup.getByRole('alert')).toContainText('Для ведения журнала нужно согласие');
            expect(creates).toBe(0);
            await tracking.press('Space');
            await nutrition.press('Space');
            await setup.getByRole('button', { name: 'Назад' }).click();
            await expect(visible).toHaveAttribute('aria-checked', 'false');
            await expect(lengths).toContainText('30 / 5 дн.');
            await next.click();
            await expect(tracking).toBeChecked();
            await expect(nutrition).toBeChecked();
            await start.click();
            await expect(page.locator('fd-cycle-journal-hero')).toBeVisible();
            expect(creates).toBe(1);
        });
    });

    test.describe(`cycle settings at ${width}px`, () => {
        test.use({ viewport: { width, height: 900 }, hasTouch: width !== desktopWidth });
        test('opens the cycle settings dialog directly from the hero', async ({ page }, testInfo) => {
            const errors: string[] = [];
            page.on('pageerror', error => errors.push(error.name));
            await page.goto('/cycle-tracking');
            const title = 'Настройки цикла';
            const settings = page.locator('fd-cycle-journal-hero').getByRole('button', { name: title, exact: true });
            await expect(settings).toBeVisible();
            await expect(page.locator('fd-page-header').getByRole('button', { name: title })).toHaveCount(0);
            await settings.click();

            const dialog = page.getByRole('dialog', { name: title });
            const panel = dialog.locator('fd-cycle-settings-dialog fd-ui-dialog');
            const footer = panel.locator('.cycle-settings__footer');
            const close = panel.getByRole('button', { name: 'Закрыть', exact: true });
            await expect(panel.getByRole('heading', { name: title })).toBeInViewport({ ratio: 1 });
            await expect(close).toBeInViewport({ ratio: 1 });
            await expect(footer.getByRole('button', { name: 'Отмена' })).toBeInViewport({ ratio: 1 });
            await expect(footer.getByRole('button', { name: /^Сохранить/u })).toBeInViewport({ ratio: 1 });
            for (const area of [panel, panel.locator('.fd-ui-dialog__body'), footer]) {
                expect(await area.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
            }
            const lengths = panel.getByRole('button', { name: /Средняя длительность/u });
            await expect(lengths).toHaveAttribute('aria-expanded', 'false');
            await expect(panel.getByRole('switch')).toHaveCount(2);
            await expect(panel.getByRole('checkbox')).toHaveCount(0);
            await expect(panel.getByRole('button', { name: /Удалить/u })).toHaveCount(0);
            await expect(panel.locator('fd-ui-date-input')).toHaveCount(0);
            await page.screenshot({ path: testInfo.outputPath('cycle-settings-dialog.png') });
            await lengths.click();
            await expect(panel.getByRole('spinbutton', { name: 'Цикл, дней' })).toHaveValue(String(profile.averageCycleLength));
            await expect(panel.getByRole('spinbutton', { name: 'Месячные, дней' })).toHaveValue(String(profile.averagePeriodLength));
            await expect(panel.getByRole('spinbutton', { name: 'Лютеиновая фаза, дней' })).toHaveValue(String(profile.lutealLength));
            expect(await panel.locator('.fd-ui-dialog__body').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
            await page.screenshot({ path: testInfo.outputPath('cycle-settings-expanded.png') });
            await close.click();
            await expect(dialog).toHaveCount(0);
            expect(errors).toEqual([]);
        });
    });

    test.describe(`cycle factors at ${width}px`, () => {
        test.use({ viewport: { width, height: 900 }, hasTouch: width !== desktopWidth });
        test('lists active factors first and lets users return to a changed factor draft', async ({ page }, testInfo) => {
            const factors = [
                {
                    id: fixtureUuid('past-factor'),
                    cycleProfileId,
                    type: 3,
                    startDate: '2026-09-05T00:00:00Z',
                    endDate: '2026-12-10T00:00:00Z',
                },
                { id: fixtureUuid('active-factor'), cycleProfileId, type: 2, startDate: '2026-12-14T00:00:00Z', endDate: null },
            ];
            await page.route(currentCycleRoute, async route =>
                route.fulfill(jsonFixture(contract, 'GET', route.request().url(), { ...profile, factors })),
            );
            await page.goto('/cycle-tracking');
            await page.getByRole('button', { name: 'Настройки цикла' }).click();
            const settings = page.locator('fd-cycle-settings-dialog');
            await settings.getByRole('button', { name: 'Факторы цикла' }).click();
            const dialog = page.locator('fd-cycle-factors-dialog');
            const items = dialog.locator('fd-cycle-factor-item');
            await expect(items.first()).toContainText('Активен');
            await expect(items.last()).toContainText('Завершён');
            await expect(dialog.locator('textarea')).toHaveCount(0);
            await expectActionFooterAsync(dialog);
            await page.screenshot({ path: testInfo.outputPath('cycle-factors-list.png') });
            await items.first().getByRole('button', { name: 'Редактировать фактор' }).click();
            await expect(items).toHaveCount(0);
            await dialog.locator('textarea').fill('Черновик');
            await dialog.locator('.fd-ui-dialog__close-button').click();
            const confirm = page.locator('fd-ui-confirm-dialog');
            await confirm.getByRole('button', { name: 'Вернуться' }).click();
            await expect(dialog.locator('textarea')).toHaveValue('Черновик');
            await dialog.getByRole('button', { name: 'Отмена' }).click();
            await confirm.getByRole('button', { name: 'Не сохранять' }).click();
            await expect(items).toHaveCount(factors.length);
            await dialog.getByRole('button', { name: 'Добавить фактор' }).click();
            await expect(dialog.locator('textarea')).toHaveValue('');
            await dialog.getByRole('button', { name: 'Отмена' }).click();
            await expect(items).toHaveCount(factors.length);
            await page.keyboard.press('Escape');
            await expect(dialog).toHaveCount(0);
            await expect(settings).toBeVisible();
        });
    });

    test.describe(`cycle dialogs at ${width}px`, () => {
        test.use({ viewport: { width, height: 900 }, hasTouch: width !== desktopWidth });
        test('opens cycle details directly and keeps form actions in the shared footer', async ({ page }, testInfo) => {
            const errors: string[] = [];
            page.on('pageerror', error => errors.push(error.name));
            await page.route(currentCycleRoute, async route =>
                route.fulfill(
                    jsonFixture(contract, 'GET', route.request().url(), {
                        ...profile,
                        menstrualEpisodes: [episode('2026-08-16', '2026-08-16')],
                    }),
                ),
            );
            await page.goto('/cycle-tracking');
            const hero = page.locator('fd-cycle-journal-hero');
            await hero.getByRole('button', { name: 'Отметить начало' }).click();
            const period = page.locator('fd-cycle-period-entry');
            await expectActionFooterAsync(period);
            await page.screenshot({ path: testInfo.outputPath('cycle-period-footer.png') });
            await period.getByRole('button', { name: 'Отмена' }).click();
            await hero.getByRole('button', { name: logWellbeing }).click();
            await expectActionFooterAsync(page.locator('fd-cycle-day-editor-dialog'));
            await page.keyboard.press('Escape');

            const observations = page.locator('fd-cycle-observations-card');
            await observations.getByRole('button', { name: 'Журнал' }).click();
            const dialog = page.locator('fd-cycle-journal-dialog');
            await expect(dialog.locator('fd-cycle-days-card')).toBeVisible();
            await expect(dialog.locator('fd-cycle-episode-history')).toHaveCount(0);
            await expectActionFooterAsync(dialog);
            await page.screenshot({ path: testInfo.outputPath('cycle-journal.png') });
            await page.keyboard.press('Escape');
            await page.getByRole('button', { name: 'Все даты' }).click();
            await expect(dialog.locator('fd-cycle-episode-history')).toBeVisible();
            await page.screenshot({ path: testInfo.outputPath('cycle-history.png') });
            await page.keyboard.press('Escape');
            await observations.getByRole('button', { name: 'Питание и цикл' }).click();
            await expect(dialog.locator('fd-cycle-nutrition-summary-card')).toBeVisible();
            await expect(dialog.locator('a')).toHaveCount(0);
            await expect(dialog.locator('.fd-ui-dialog__footer')).toBeHidden();
            await page.keyboard.press('Escape');
            await hero.getByRole('button', { name: 'Настройки цикла' }).click();
            const settings = page.locator('fd-cycle-settings-dialog');
            await expectActionFooterAsync(settings);
            await settings.getByRole('button', { name: 'Факторы цикла' }).click();
            await expectActionFooterAsync(dialog);
            await expect(dialog.locator('fd-cycle-factor-list')).toBeHidden();
            await page.screenshot({ path: testInfo.outputPath('cycle-factors.png') });
            await page.keyboard.press('Escape');
            await expect(dialog).toHaveCount(0);
            await expect(settings).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(settings).toHaveCount(0);
            expect(errors).toEqual([]);
        });
    });

    test.describe(`period history at ${width}px`, () => {
        test.use({ viewport: { width, height: 900 }, hasTouch: width !== desktopWidth });
        test('shows compact date ranges and keeps secondary actions with their period', async ({ page }, testInfo) => {
            const errors: string[] = [];
            page.on('pageerror', error => errors.push(error.name));
            const single = episode('2026-08-16', '2026-08-16');
            const menstrualEpisodes = [
                { ...episode('2026-12-20', '2026-12-20'), endDate: null },
                { ...episode('2026-11-18', '2026-11-21'), excludedFromPredictions: true },
                { ...episode('2026-09-30', '2026-10-03'), status: 0 },
                single,
            ];
            await page.route(currentCycleRoute, async route =>
                route.fulfill(jsonFixture(contract, 'GET', route.request().url(), { ...profile, menstrualEpisodes })),
            );
            await page.goto('/cycle-tracking');
            await page.getByRole('button', { name: 'Все даты' }).click();
            const history = page.locator('fd-cycle-episode-history');
            const rows = history.locator('.cycle-tracking__episode');
            await expect(rows).toHaveCount(menstrualEpisodes.length);
            await expect(rows.first()).toContainText('Окончание не указано');
            const status = rows.last().locator('.episode__status');
            expect(
                await status.evaluate(element => element.clientHeight <= Number.parseFloat(getComputedStyle(element).lineHeight) + 1),
            ).toBe(true);
            await expect(rows.nth(1)).toContainText('Не участвует в прогнозах');
            await expect(rows.nth(2).getByRole('button')).toHaveCount(0);
            await expect(rows.last().locator('strong')).toHaveText('16 авг. 2026 г.');
            await expect(rows.nth(1).locator('strong')).toHaveText(/18\s*–\s*21 нояб\. 2026 г\./u);
            expect(await history.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
            await page.screenshot({ path: testInfo.outputPath('period-list.png') });
            const more = rows.nth(1).getByRole('button', { name: 'Действия с записью' });
            await more.click();
            const menu = page.getByRole('menu');
            await expect(menu.getByRole('menuitem', { name: 'Вернуть в прогнозы' })).toBeInViewport({ ratio: 1 });
            await expect(menu.getByRole('menuitem', { name: 'Снять подтверждение' })).toBeInViewport({ ratio: 1 });
            await page.screenshot({ path: testInfo.outputPath('period-menu.png') });
            await menu.getByRole('menuitem', { name: 'Снять подтверждение' }).click();
            const confirm = page.locator('fd-ui-confirm-dialog');
            await expect(confirm).toContainText('18 ноября 2026');
            await confirm.getByRole('button', { name: 'Отмена' }).click();
            await expect(menu).toHaveCount(0);
            await expect(more).toBeFocused();
            await rows.last().getByRole('button', { name: 'Изменить даты' }).click();
            await expect(history.locator('form input').first()).toHaveValue('16.08.2026');
            const save = history.getByRole('button', { name: 'Сохранить даты' });
            const cancel = history.getByRole('button', { name: 'Отмена' });
            await expect(save).toBeInViewport({ ratio: 1 });
            const cancelTop = await cancel.evaluate(element => element.getBoundingClientRect().top);
            const saveTop = await save.evaluate(element => element.getBoundingClientRect().top);
            expect(Math.abs(cancelTop - saveTop)).toBeLessThanOrEqual(1);
            await page.screenshot({ path: testInfo.outputPath('period-edit.png') });
            await cancel.click();
            await expect(rows).toHaveCount(menstrualEpisodes.length);
            expect(errors).toEqual([]);
        });
    });

    test.describe(`cycle calendar at ${width}px`, () => {
        test.use({ viewport: { width, height: 900 }, hasTouch: width !== desktopWidth });
        test('keeps calendar, observations and history stable across days and months', async ({ page }) => {
            await page.goto('/cycle-tracking');
            const calendar = page.locator('fd-cycle-calendar-card');
            const observations = page.locator('fd-cycle-observations-card');
            const journal = page.locator('.cycle-journal');
            const editor = page.getByRole('dialog', { name: wellbeingTitle });
            await expect(observations.locator('.observation-day')).toBeVisible();
            const heights = await cardHeightsAsync(page);
            for (const [date, label] of [
                ['2026-12-24', '24.12.2026'],
                ['2026-12-23', '23.12.2026'],
                ['2026-12-26', 'Сегодня'],
            ] as const) {
                await calendar.locator(`[data-date="${date}"]`).click();
                await expect(editor.locator('fd-ui-date-input input')).toHaveValue(label);
                await expect(editor.getByRole('button', { name: periodStart })).toBeVisible({ visible: date !== '2026-12-26' });
                await page.keyboard.press('Escape');
                await expect(editor).toHaveCount(0);
                expect(await cardHeightsAsync(page)).toEqual(heights);
            }
            await expect(journal).toHaveCount(0);
            await observations.getByRole('button', { name: 'Журнал' }).click();
            await expect(journal.locator('fd-cycle-day-item')).toBeVisible();
            await journal.getByRole('button', { name: editEntry }).click();
            await expect(editor.locator('fd-ui-date-input input')).toHaveValue('24.12.2026');
            await expect(editor.getByRole('button', { name: 'Сохранить изменения' })).toBeInViewport({ ratio: 1 });
            await expect(editor.getByRole('button', { name: 'Тяга к еде', exact: true })).toHaveAttribute('aria-pressed', 'true');
            await page.keyboard.press('Escape');
            await expect(editor).toHaveCount(0);
            await page.keyboard.press('Escape');
            await expect(journal).toHaveCount(0);
            await page.getByRole('button', { name: 'Подробнее о прогнозе' }).click();
            await expect(journal.locator('fd-cycle-prediction-card')).toBeVisible();
            await expect(journal.locator('fd-cycle-days-card')).toBeHidden();
            await page.keyboard.press('Escape');
            await expect(journal).toHaveCount(0);
            expect(await cardHeightsAsync(page)).toEqual(heights);

            await calendar.getByRole('button', { name: 'Предыдущий месяц' }).click();
            await expect(calendar.locator('[data-date="2026-11-01"]')).toBeVisible();
            expect(await cardHeightsAsync(page)).toEqual(heights);
        });
    });
}

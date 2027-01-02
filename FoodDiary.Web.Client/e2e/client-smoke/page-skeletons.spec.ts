import { expect, type Locator, type Page, test } from '@playwright/test';

import { FIXTURE_USER_ID } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import {
    createBillingOverview,
    createClientApiResponse,
    createDashboardSnapshot,
    createMealsOverview,
    createOwnedRecipe,
} from '../support/client-api-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';
import { shoppingOverview } from '../support/shopping-list-fixtures';

const contract = new OpenApiFixtures();
const defaultHorizontalTolerance = 20;
const mobileViewport = { width: 390, height: 844 };
const desktopViewport = { width: 1440, height: 950 };
const viewports = [desktopViewport, mobileViewport];
const tabletViewport = { width: 820, height: 1100 };
const viewportsWithTablet = [...viewports, tabletViewport];
const diaryViewports = [...viewportsWithTablet, { width: 320, height: 800 }];
const wideTabletViewport = { width: 1024, height: 950 };
const dashboardViewports = [...viewports, wideTabletViewport];
const cycleViewports = [
    ...viewportsWithTablet,
    { width: 767, height: 1024 },
    { width: 769, height: 1024 },
    wideTabletViewport,
    { width: 1280, height: 900 },
];
const cycleMonthTiles = 42;
const minCycleDayWidth = 40;
const fastingPage = { path: '/fasting', apiPath: '/fasting/overview' };
const recipesApiPath = '/recipes/overview';
const filteredRecipeList = '/recipes?layout=list&category=main_courses';
const wideFastingColumns = 3;
const fastingCompactWidthRem = 42;
const fastingStackedHistoryWidth = 760;
const dashboardWeekStart = 13;
const diaryDate = '2026-05-07';
const diaryMacroCount = 4;
const lessonId = fixtureUuid('skeleton-lesson');
const planId = '6f104c24-8a57-5f35-b5d3-63d2c4dc1ba3';

type Section = {
    selector: string;
    placeholderSelector?: string;
    tolerance: number;
    horizontalTolerance?: number;
    heightTolerance?: number;
    variableHeight?: boolean;
    flush?: boolean;
    desktopOnly?: boolean;
    hideOnPhone?: boolean;
};
type MeasuredMonth = { month: string; desktopDayHeight: number; touchDayHeight: number };
type Scenario = { path: string; apiPath?: string; response?: object; sections: Section[]; history?: MeasuredMonth };
type Bounds = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;

// Compare shared layout landmarks rather than freezing the text, colors or article count in screenshots.
const scenarios: Scenario[] = [
    {
        path: '/premium',
        apiPath: '/billing/overview',
        response: { ...createBillingOverview(), availableProviders: ['Paddle'] },
        sections: [
            { selector: 'fd-premium-overview-card', tolerance: 4, heightTolerance: 20, flush: true },
            { selector: 'fd-premium-benefits-card', tolerance: 20, heightTolerance: 32 },
            { selector: 'fd-premium-plans-card', tolerance: 32, heightTolerance: 36 },
        ],
    },
    {
        path: '/recipes',
        apiPath: recipesApiPath,
        response: recipeOverview(),
        sections: [
            { selector: '.recent-recipes', tolerance: 2, horizontalTolerance: 1 },
            { selector: '.recipe-grid .cookbook-card', tolerance: 4, horizontalTolerance: 1 },
            { selector: '.recipe-grid .cover', tolerance: 4, horizontalTolerance: 1 },
        ],
    },
    {
        path: filteredRecipeList,
        apiPath: recipesApiPath,
        response: recipeOverview(),
        sections: [{ selector: '.recipe-grid.compact .cookbook-card.compact', tolerance: 4, horizontalTolerance: 1 }],
    },
    {
        path: '/products',
        apiPath: '/products/overview',
        sections: [
            { selector: '.product-catalog__row', placeholderSelector: '.product-catalog__placeholder', tolerance: 12, heightTolerance: 20 },
        ],
    },
    {
        path: '/meals',
        apiPath: '/meals/overview',
        response: {
            ...createMealsOverview(),
            datesWithMeals: [diaryDate],
            daySummaries: [
                {
                    date: diaryDate,
                    mealCount: 2,
                    totalCalories: 1810,
                    calorieGoal: 2358,
                    totalProteins: 116,
                    proteinGoal: 150,
                    totalFats: 90,
                    fatGoal: 95,
                    totalCarbs: 132,
                    carbGoal: 200,
                    totalFiber: 10,
                    fiberGoal: 28,
                },
            ],
        },
        sections: [
            { selector: 'fd-diary-summary', tolerance: 1, horizontalTolerance: 1 },
            {
                selector: 'fd-diary-summary fd-ui-progress-ring',
                placeholderSelector: 'fd-diary-summary .ring',
                tolerance: 1,
                horizontalTolerance: 1,
            },
            ...Array.from({ length: diaryMacroCount }, (_, index) => ({
                selector: `fd-diary-summary .nutrient:nth-child(${index + 1}) .track`,
                tolerance: 1,
                horizontalTolerance: 1,
            })),
            { selector: 'fd-meal-list-rows', placeholderSelector: '.pending', tolerance: 16, variableHeight: true },
        ],
    },
    {
        path: '/meal-plans',
        response: {
            page: 1,
            limit: 50,
            totalItems: 1,
            totalPages: 1,
            data: [
                {
                    id: planId,
                    name: 'Balanced week',
                    dietType: 'Balanced',
                    isCurated: true,
                    durationDays: 7,
                    totalRecipes: 7,
                    averageCaloriesPerDay: 420,
                    mealsPerDay: 1,
                },
            ],
        },
        sections: [{ selector: 'article.meal-plan-card', placeholderSelector: '[data-skeleton="meal-plan-card"]', tolerance: 20 }],
    },
    {
        path: `/meal-plans/${planId}`,
        sections: [
            {
                selector: '[data-tour-id="meal-plan-detail-header"]',
                placeholderSelector: '[data-skeleton="meal-plan-header"]',
                flush: true,
                tolerance: 48,
                variableHeight: true,
            },
        ],
    },
    {
        path: '/weekly-check-in',
        sections: [
            {
                selector: 'fd-weekly-overview',
                placeholderSelector: '[data-skeleton="overview"]',
                tolerance: 48,
                variableHeight: true,
                flush: true,
            },
            { selector: 'fd-weekly-days', placeholderSelector: '[data-skeleton="days"]', tolerance: 70, variableHeight: true },
        ],
    },
    {
        ...fastingPage,
        response: activeFastingOverview(),
        sections: [
            { selector: '.fasting-redesign__hero', placeholderSelector: '[data-skeleton="timer"]', tolerance: 1, horizontalTolerance: 1 },
            {
                selector: '[data-tour-id="fasting-stats"]',
                placeholderSelector: '[data-skeleton="week"]',
                tolerance: 1,
                horizontalTolerance: 1,
            },
            {
                selector: '[data-tour-id="fasting-history"]',
                placeholderSelector: '[data-skeleton="history"]',
                tolerance: 1,
                horizontalTolerance: 1,
            },
        ],
    },
    {
        path: '/dashboard',
        response: {
            ...createDashboardSnapshot(),
            tdeeInsight: null,
            weight: { latest: null, previous: null, desiredWeightKg: null },
            waist: { latest: null, previous: null, desiredWaistCm: null },
            // A real empty week still has selectable dates and the day's four nutrient controls.
            weeklyCalories: Array.from({ length: 7 }, (_, index) => ({
                date: `2026-04-${dashboardWeekStart + index}T00:00:00.000Z`,
                calories: 0,
                proteins: 0,
                fats: 0,
                carbs: 0,
                fiber: 0,
            })),
        },
        sections: [
            { selector: '.dashboard__grid', tolerance: 24, variableHeight: true },
            { selector: 'fd-dashboard-summary-block', placeholderSelector: '[data-skeleton="summary"]', tolerance: 12 },
            { selector: 'fd-dashboard-meals-block', placeholderSelector: '[data-skeleton="meals"]', tolerance: 24, heightTolerance: 1 },
            {
                selector: '.weight-trend-card[data-measurement-kind="weight"]',
                placeholderSelector: '[data-skeleton="weight"] .measurement',
                tolerance: 48,
                heightTolerance: 1,
            },
            {
                selector: '.weight-trend-card[data-measurement-kind="length"]',
                placeholderSelector: '[data-skeleton="waist"] .measurement',
                tolerance: 48,
                heightTolerance: 1,
            },
            { selector: '.tdee-card', placeholderSelector: '[data-skeleton="tdee"] .tdee-card', tolerance: 48, heightTolerance: 1 },
            {
                selector: '.daily-advice-card',
                placeholderSelector: '[data-skeleton="advice"] .daily-advice-card',
                tolerance: 48,
                variableHeight: true,
            },
            { selector: '.cycle-summary-card', placeholderSelector: '[data-skeleton="cycle"] .cycle', tolerance: 48, heightTolerance: 1 },
            {
                selector: 'fd-dashboard-hydration-block',
                placeholderSelector: '[data-skeleton="hydration"]',
                tolerance: 48,
                heightTolerance: 2,
            },
            {
                selector: '.nutrition-trend',
                placeholderSelector: '[data-skeleton="nutrition"] .nutrition',
                tolerance: 48,
                horizontalTolerance: 2,
                heightTolerance: 2,
            },
            {
                selector: '.nutrition-trend__range',
                placeholderSelector: '[data-skeleton="nutrition"] .nutrition-heading > fd-skeleton',
                tolerance: 48,
                horizontalTolerance: 2,
                variableHeight: true,
            },
        ],
    },
    {
        path: '/shopping-lists',
        apiPath: '/shopping-lists/overview',
        response: shoppingOverview(),
        sections: [
            { selector: '.shopping-list__summary', tolerance: 32, heightTolerance: 1 },
            { selector: '.shopping-list__rail', tolerance: 36, hideOnPhone: true, variableHeight: true },
            { selector: '.shopping-list__workspace', tolerance: 36, variableHeight: true },
            {
                selector: '.shopping-list__quick-add-row',
                placeholderSelector: '.shopping-list__quick-add-placeholder',
                tolerance: 2,
                heightTolerance: 1,
            },
            {
                selector: '.shopping-list__item',
                placeholderSelector: '.shopping-list__placeholder',
                tolerance: 32,
                heightTolerance: 1,
            },
        ],
    },
    // August fills six weeks. December distributes the same calendar height across five rows.
    ...historyScenarios('weight', { month: '2026-08', desktopDayHeight: 40, touchDayHeight: 44 }),
    ...historyScenarios('waist', { month: '2026-12', desktopDayHeight: 48.6, touchDayHeight: 53.4 }),
    {
        path: '/cycle-tracking',
        apiPath: '/cycles/current',
        response: {
            id: fixtureUuid('skeleton-cycle'),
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
            discreetNotifications: true,
            goal: 0,
            reproductiveState: 0,
            hideFromDashboard: false,
            bleedingEntries: [],
            symptoms: [],
            factors: [],
            fertilitySignals: [],
            menstrualEpisodes: [],
            dayNotes: [],
        },
        sections: [
            {
                selector: 'fd-cycle-journal-hero',
                placeholderSelector: '[data-skeleton="cycle-hero"]',
                tolerance: 1,
                horizontalTolerance: 1,
            },
            {
                selector: 'fd-cycle-calendar-card',
                placeholderSelector: '[data-skeleton="cycle-calendar"]',
                tolerance: 1,
                horizontalTolerance: 1,
            },
            {
                selector: 'fd-cycle-observations-card',
                placeholderSelector: '[data-skeleton="cycle-observations"]',
                tolerance: 1,
                horizontalTolerance: 1,
            },
            {
                selector: 'fd-cycle-history-card',
                placeholderSelector: '[data-skeleton="cycle-history"]',
                tolerance: 1,
                horizontalTolerance: 1,
            },
        ],
    },
    {
        path: '/statistics',
        apiPath: '/statistics/summary',
        response: { nutrition: [], weight: [], waist: [], days: [] },
        sections: [
            { selector: 'fd-statistics-overview-card', tolerance: 32, flush: true },
            { selector: 'fd-statistics-nutrition-trend-card', tolerance: 48 },
            { selector: 'fd-statistics-meal-structure-card', tolerance: 48 },
            { selector: 'fd-statistics-diet-stability-card', tolerance: 32, heightTolerance: 1 },
            { selector: 'fd-statistics-body-trend-card', tolerance: 48 },
        ],
    },
    {
        path: '/goals',
        sections: [
            { selector: '.goals-editor__nutrition', tolerance: 40 },
            { selector: '.goals-editor__week', tolerance: 48 },
            { selector: '.goals-editor__side > fd-ui-card:first-child', tolerance: 48 },
            { selector: '.goals-editor__side > fd-ui-card:last-child', tolerance: 64 },
        ],
    },
    {
        path: '/gamification',
        response: {
            currentStreak: 1,
            longestStreak: 2,
            totalMealsLogged: 3,
            healthScore: 0,
            weeklyAdherence: 0,
            badges: [
                { key: 'meals_10', category: 'meals', threshold: 10, progress: 3, isEarned: false },
                { key: 'streak_7', category: 'streak', threshold: 7, progress: 2, isEarned: false },
                { key: 'water_days_7', category: 'habits', threshold: 7, progress: 1, isEarned: false },
                { key: 'academy_articles_5', category: 'academy', threshold: 5, progress: 1, isEarned: false },
            ],
        },
        sections: [
            { selector: '.habit-path__hero-card', tolerance: 32 },
            { selector: '.habit-path__stats', tolerance: 32 },
            { selector: '.shelf__row', tolerance: 40 },
        ],
    },
    {
        path: '/lessons',
        response: academyResponse(),
        sections: [
            { selector: '.academy-progress', tolerance: 32 },
            { selector: '.categories', tolerance: 32 },
            { selector: '.lessons-list__articles', tolerance: 48, variableHeight: true },
        ],
    },
    {
        path: `/lessons/${lessonId}`,
        response: {
            id: lessonId,
            title: 'How to build a balanced plate',
            summary: 'Combine vegetables, grains and protein in one simple meal.',
            content:
                '<h2>Key takeaways</h2><ul><li>Choose a mix of foods.</li></ul>' +
                '<h2>Start with vegetables</h2><p>Try a mix of roasted carrots and greens.</p>' +
                '<h2>Add protein</h2><p>Choose beans or eggs.</p>' +
                '<h2>Choose a grain</h2><p>Try brown rice or bulgur.</p>' +
                '<h2>Put it together</h2><p>Serve the vegetables and beans over rice.</p>',
            category: 'NutritionBasics',
            difficulty: 'Beginner',
            estimatedReadMinutes: 4,
            isRead: false,
        },
        sections: [
            { selector: '.lesson-detail__hero', tolerance: 32 },
            { selector: '.lesson-detail__main', tolerance: 32, variableHeight: true },
            { selector: '.lesson-detail__rail', tolerance: 32, variableHeight: true, desktopOnly: true },
        ],
    },
];

function recipeOverview(): object {
    const item = { ...createOwnedRecipe(), name: 'Боул' };
    return {
        recentItems: [item],
        allRecipes: { data: [item], page: 1, limit: 12, totalPages: 1, totalItems: 1 },
        favoriteItems: [],
        mineTotalCount: 1,
        favoriteTotalCount: 0,
    };
}

function activeFastingOverview(): object {
    const dates = ['2026-11-18', '2026-11-17', '2026-11-16'];
    const hours = 16;
    const currentSession = {
        id: fixtureUuid('fasting-skeleton'),
        startedAtUtc: '2026-11-19T00:20:00Z',
        endedAtUtc: null,
        initialPlannedDurationHours: hours,
        addedDurationHours: 0,
        durationRevision: 0,
        plannedDurationHours: hours,
        protocol: 'Fast16Eat8',
        planType: 'Intermittent',
        occurrenceKind: 'FastingWindow',
        isCompleted: false,
        status: 'Active',
        symptoms: [],
        checkIns: [],
    };
    const data = dates.map(date => ({
        ...currentSession,
        id: fixtureUuid(`fasting-${date}`),
        startedAtUtc: `${date}T02:00:00Z`,
        endedAtUtc: `${date}T18:00:00Z`,
        isCompleted: true,
        status: 'Completed',
    }));
    return {
        currentSession,
        stats: {
            totalCompleted: data.length,
            currentStreak: data.length,
            averageDurationHours: hours,
            endedFastCountLast30Days: data.length,
            completionRateLast30Days: 100,
            checkInRateLast30Days: 100,
            topSymptom: 'irritability',
        },
        insights: { alerts: [], insights: [] },
        week: dates.map(date => ({ date, durationHours: hours, sessionCount: 1, completedCount: 1, withCheckInCount: 1 })),
        history: { data, page: 1, limit: 10, totalPages: 1, totalItems: data.length },
    };
}

function historyScenarios(metric: 'weight' | 'waist', history: MeasuredMonth): Scenario[] {
    const { month } = history;
    const path = `/${metric}-history`;
    const apiPath = `/${metric}-entries/page-summary`;
    const sections: Section[] = [
        { selector: `fd-${metric}-history-overview-card`, tolerance: 32 },
        { selector: 'fd-measurement-history-chart', tolerance: 48 },
        { selector: 'fd-measurement-history-calendar', tolerance: 48 },
    ];
    const samples = [
        { date: `${month}-18T00:00:00Z`, value: 78.5 },
        { date: `${month}-19T00:00:00Z`, value: 78.2 },
    ];
    const entries = samples
        .map(({ date, value }) => ({
            date,
            userId: FIXTURE_USER_ID,
            id: fixtureUuid(`${metric}-${date}`),
            revision: '1',
            [metric === 'weight' ? 'weightKg' : 'circumferenceCm']: value,
        }))
        .reverse();
    const summary = samples.map(({ date, value }) => ({
        startDate: date,
        endDate: date,
        [metric === 'weight' ? 'averageWeightKg' : 'averageCircumferenceCm']: value,
    }));
    const goal = metric === 'weight' ? { desiredWeightKg: 75, startWeightKg: 79 } : { desiredWaistCm: 75, startWaistCm: 79 };
    return [
        { path, apiPath, sections },
        {
            path,
            apiPath,
            history,
            response: {
                entries,
                latest: entries[0],
                summary,
                heightCm: 175,
                goal: { ...goal, startedAtUtc: `${month}-17T00:00:00Z` },
                goalHistory: [],
            },
            sections: [...sections, { selector: '.calendar__days' }, { selector: '.stats' }].map(({ selector }) => ({
                selector,
                tolerance: 1,
                horizontalTolerance: 1,
            })),
        },
    ];
}

function academyResponse(): object {
    const categories = ['NutritionBasics', 'Hydration', 'FoodQuality', 'CookingTips', 'MealTiming'];
    const articles = categories.map(category => ({
        id: fixtureUuid(`skeleton-${category}`),
        category,
        title: `Introduction to ${category}`,
        difficulty: 'Beginner',
        estimatedReadMinutes: 5,
        isRead: false,
    }));
    return {
        availableCategories: categories,
        categoryProgress: categories.map(category => ({
            category,
            label: category,
            icon: 'eco',
            color: 'teal',
            readCount: 0,
            totalCount: 1,
        })),
        nextLesson: articles[0],
        items: articles.slice(1),
        totalLessonCount: articles.length,
        readLessonCount: 0,
        totalCount: articles.length - 1,
        page: 1,
        pageSize: 10,
        totalPages: 1,
    };
}

async function measureAsync(root: Locator, selector: string): Promise<Bounds> {
    const target = root.locator(selector).first();
    await expect(target).toBeVisible();
    const box = await target.boundingBox();
    if (box === null) {
        throw new Error(`Missing visible landmark ${selector}`);
    }
    return box;
}

async function measurePlaceholderAsync(skeleton: Locator, section: Section, viewportWidth: number): Promise<Bounds | null> {
    const selector = section.placeholderSelector ?? section.selector;
    if (
        (viewportWidth !== desktopViewport.width && section.desktopOnly === true) ||
        (viewportWidth === mobileViewport.width && section.hideOnPhone === true)
    ) {
        await expect(skeleton.locator(selector)).toBeHidden();
        return null;
    }
    return measureAsync(skeleton, selector);
}

async function checkFlushCardAsync(host: Locator): Promise<void> {
    const card = host.locator('.fd-ui-card--density-flush');
    await expect(card).toHaveCSS('padding', '0px');
    await expect(card.locator(':scope > .fd-ui-card__content')).toHaveCSS('gap', '0px');
}

async function checkSectionAsync(body: Locator, section: Section, placeholder: Bounds | null): Promise<void> {
    if (placeholder === null) {
        await expect(body.locator(section.selector)).toBeHidden();
        return;
    }
    const box = await measureAsync(body, section.selector);
    if (section.flush === true) {
        await checkFlushCardAsync(body.locator(section.selector));
    }
    const horizontal = section.horizontalTolerance ?? defaultHorizontalTolerance;
    const tolerance = {
        x: horizontal,
        width: horizontal,
        y: section.tolerance,
        height: section.heightTolerance ?? section.tolerance,
    };
    for (const axis of ['x', 'y', 'width', 'height'] as const) {
        if (axis === 'height' && section.variableHeight === true) {
            continue;
        }
        expect(Math.abs(box[axis] - placeholder[axis]), `${section.selector} ${axis}`).toBeLessThanOrEqual(tolerance[axis]);
    }
}

async function checkWidthAsync(page: Page): Promise<void> {
    await page.evaluate(async () => {
        await document.fonts.ready;
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

const quickAddSelector = 'fd-dashboard-quick-add .dashboard__quick-add';
const mealDraft = 'Two eggs and toast';

async function startMealDraftAsync(body: Locator): Promise<Bounds> {
    await expect(body.locator('fd-page-skeleton fd-dashboard-quick-add, [data-skeleton="quick-add"]')).toHaveCount(0);
    const bounds = await measureAsync(body, quickAddSelector);
    const input = body.locator(quickAddSelector).getByRole('textbox');
    await expect(input).toBeEditable();
    await input.fill(mealDraft);
    await expect(input).toBeFocused();
    return bounds;
}

async function checkMealDraftAsync(body: Locator, initial: Bounds): Promise<void> {
    const input = body.locator(quickAddSelector).getByRole('textbox');
    await expect(input).toHaveValue(mealDraft);
    await expect(input).toBeFocused();
    const loaded = await measureAsync(body, quickAddSelector);
    for (const axis of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs(loaded[axis] - initial[axis]), `Quick add ${axis}`).toBeLessThanOrEqual(1);
    }
}

function isTrackingScenario(scenario: Scenario): boolean {
    return scenario.history !== undefined || scenario.path === '/cycle-tracking' || scenario.path === fastingPage.path;
}

function usesRussianTouchLayout(scenario: Scenario): boolean {
    return isTrackingScenario(scenario) || scenario.apiPath === recipesApiPath || scenario.path === '/meals';
}

async function checkRecipePreviewAsync(root: Locator, path: string): Promise<void> {
    if (path === filteredRecipeList) {
        await expect(root.locator('.recent-recipes')).toHaveCount(0);
    }
}

async function setScenarioTimeAsync(page: Page, { path, history }: Scenario): Promise<void> {
    if (history !== undefined) {
        await page.clock.setFixedTime(new Date(`${history.month}-19T12:00:00Z`));
    }
    if (path === '/dashboard') {
        await page.clock.setFixedTime(new Date('2026-04-19T12:00:00Z'));
    }
    if (path === '/meals') {
        await page.clock.setFixedTime(new Date(`${diaryDate}T12:00:00Z`));
    }
    if (path === fastingPage.path) {
        await page.clock.setFixedTime(new Date('2026-11-19T12:00:00Z'));
    }
    if (path === '/cycle-tracking') {
        // Exercise a week spanning two years, when localised captions are longest.
        await page.clock.setFixedTime(new Date('2027-01-01T12:00:00Z'));
    }
}

async function prepareSessionAsync(page: Page, scenario: Scenario, uiStyle: string | null): Promise<void> {
    const { path } = scenario;
    await setScenarioTimeAsync(page, scenario);
    const session = await installClientAuthApiAsync(page);
    session.authenticated = true;
    if (uiStyle !== null) {
        session.user.uiStyle = uiStyle;
        session.user.dashboardLayout = { setupHintDismissed: true };
    }
    if (usesRussianTouchLayout(scenario)) {
        session.user.language = 'ru';
    }
    if (path === '/cycle-tracking') {
        await page.route('**/api/v1/cycles/current/nutrition-summary?*', async route => route.fulfill({ status: 204 }));
    }
    if (path === '/meal-plans') {
        session.user.language = uiStyle === 'classic' ? 'ru' : 'en';
        for (const resource of ['active', planId]) {
            const endpoint = `/api/v1/meal-plans/${resource}`;
            await page.route(`**${endpoint}`, async route => {
                await route.fulfill(createClientApiResponse(contract, 'GET', endpoint));
            });
        }
    }
}

async function routeScenarioResponseAsync(page: Page, scenario: Scenario, pending?: Promise<void>): Promise<void> {
    await page.route(/\/api\/v1\/(?:weight|waist)-entries\/latest(?:\?|$)/u, async route => {
        await route.fulfill(createClientApiResponse(contract, 'GET', new URL(route.request().url()).pathname));
    });
    await page.route(
        url => url.pathname === `/api/v1${scenario.apiPath ?? scenario.path}`,
        async route => {
            const path = new URL(route.request().url()).pathname;
            const response =
                scenario.response !== undefined
                    ? jsonFixture(contract, 'GET', path, scenario.response)
                    : createClientApiResponse(contract, 'GET', path);
            if (pending !== undefined) {
                await pending;
            }
            await route.fulfill(response);
        },
    );
}

async function checkAdvicePlaceholderAsync(skeleton: Locator): Promise<void> {
    const advice = skeleton.locator('[data-skeleton="advice"]');
    const textLines = 3;
    await expect(advice.locator('[role="heading"]')).toHaveText('Daily tip');
    await expect(advice.locator('.fd-ui-card-heading__icon')).toBeVisible();
    await expect(advice.locator('.daily-advice-card__text .fd-skeleton')).toHaveCount(textLines);
    await expect(advice.locator('.daily-advice-card__category .fd-skeleton')).toBeVisible();
}

async function checkMeasurementHeadingsAsync(skeleton: Locator): Promise<void> {
    for (const kind of ['weight', 'waist']) {
        const heading = skeleton.locator(`[data-skeleton="${kind}"] .measurement .heading .fd-skeleton`);
        await expect(heading).toHaveCount(2);
        await expect(heading.first()).toBeVisible();
        await expect(heading.last()).toBeVisible();
    }
}

async function checkCatalogAsync(page: Page, body: Locator, viewport: typeof mobileViewport, uiStyle: string | null): Promise<void> {
    if (viewport.width === mobileViewport.width) {
        await page.setViewportSize({ width: 320, height: viewport.height });
        await checkWidthAsync(page);
    }
    const title = uiStyle === 'classic' ? 'Что будем готовить?' : 'What shall we cook?';
    await expect(body.getByRole('heading', { name: title })).toBeVisible();
    const link = body.locator('article.meal-plan-card a');
    await expect
        .poll(async () => link.locator('img').evaluate(image => (image instanceof HTMLImageElement ? image.naturalWidth : 0)))
        .toBeGreaterThan(0);
    await link.press('Enter');
    await expect(page).toHaveURL(`/meal-plans/${planId}?catalog=1`);
    await page.goBack();
    await expect(link).toBeVisible();
}

async function checkAcademyAsync(body: Locator, viewportWidth: number): Promise<void> {
    const directCategories = 3;
    const minimumTarget = 40;
    const compactSurface = 32;
    const categories = body.locator('.categories > button');
    await expect(categories).toHaveCount(directCategories);
    const first = await measureAsync(body, '.categories > button:first-child');
    const third = await measureAsync(body, '.categories > button:nth-child(3)');
    if (viewportWidth !== mobileViewport.width) {
        expect(third.y).toBeCloseTo(first.y, 0);
    } else {
        expect(third.x).toBeCloseTo(first.x, 0);
        expect(third.y).toBeGreaterThanOrEqual(first.y + first.height);
    }
    if (viewportWidth === mobileViewport.width) {
        const read = await measureAsync(body, '.academy-progress__actions button');
        const surface = await measureAsync(body, '.academy-progress__actions .fd-ui-button__content');
        expect(read.height).toBeGreaterThanOrEqual(minimumTarget);
        expect(surface.height).toBeCloseTo(compactSurface, 0);
    }
    const unread = body.getByRole('switch', { name: 'Unread only' });
    await expect(unread).toBeVisible();
    const target = await measureAsync(body, '.lessons-list__unread button');
    expect(target.height).toBeGreaterThanOrEqual(minimumTarget);
    await unread.getByText('Unread only').click();
    await expect(unread).toBeChecked();
    await unread.press('Space');
    await expect(unread).not.toBeChecked();
}

async function checkShoppingListsAsync(body: Locator, viewportWidth: number): Promise<void> {
    const minimumTarget = 40;
    for (const owner of ['.shopping-list__heading', '.shopping-list__item']) {
        const menu = await measureAsync(body, `${owner} .shopping-list__item-actions button`);
        expect(Math.min(menu.width, menu.height)).toBeGreaterThanOrEqual(minimumTarget);
    }
    const picker = '.shopping-list__picker button';
    if (viewportWidth !== mobileViewport.width) {
        await expect(body.locator(picker)).toBeHidden();
        const rail = await measureAsync(body, '.shopping-list__rail');
        const workspace = await measureAsync(body, '.shopping-list__workspace');
        expect(rail.x + rail.width).toBeLessThanOrEqual(workspace.x);
        return;
    }
    const target = await measureAsync(body, picker);
    expect(target.height).toBeGreaterThanOrEqual(minimumTarget);
    await body.locator(picker).click();
    const dialog = body.page().getByRole('dialog');
    await expect(dialog.getByRole('button', { name: /На неделю/u, pressed: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: /На дачу/u, pressed: false })).toBeVisible();
}

async function checkHistoryAsync(body: Locator, width: number, style: string | null, history: MeasuredMonth): Promise<void> {
    const desktop = width === desktopViewport.width;
    const phone = width === mobileViewport.width;
    const plot = await measureAsync(body, 'fd-measurement-history-plot [role="slider"]');
    // The compact rail leaves enough room for the taller plot in both tablet themes.
    const expected = style === 'classic' ? { desktop: 184, tablet: 180, phone: 140 } : { desktop: 196, tablet: 180, phone: 140 };
    const expectedHeight = desktop ? expected.desktop : phone ? expected.phone : expected.tablet;
    expect(Math.abs(plot.height - expectedHeight), 'Chart drawing height').toBeLessThanOrEqual(1);
    await expect(body.locator('.calendar__day--measured')).toHaveCount(2);
    const grid = await measureAsync(body, '.calendar__days');
    const day = await measureAsync(body, '.calendar__day--measured');
    const gap = 3;
    const weekdays = 7;
    expect(day.width).toBeCloseTo((grid.width + gap) / weekdays - gap, 0);
    expect(day.height).toBeCloseTo(desktop ? history.desktopDayHeight : history.touchDayHeight, 0);
    if (!desktop) {
        const minimumTarget = 40;
        const periodOptions = 3;
        const monthArrows = 2;
        const buttons = body.locator('.calendar__month button, fd-measurement-history-period [role="radio"]');
        await expect(buttons).toHaveCount(monthArrows + periodOptions);
        for (const button of await buttons.all()) {
            const target = await button.evaluate(element => Math.min(element.clientWidth, element.clientHeight));
            expect(target, 'Period and month control target').toBeGreaterThanOrEqual(minimumTarget);
        }
    }
}

async function checkCycleLayoutAsync(body: Locator, viewportWidth: number): Promise<void> {
    const journal = body.locator('.cycle-tracking__journal');
    const calendar = await measureAsync(journal, 'fd-cycle-calendar-card');
    const observations = await measureAsync(journal, 'fd-cycle-observations-card');
    const link = await measureAsync(journal, 'fd-cycle-observations-card .heading button');
    const day = await measureAsync(journal, '.fd-ui-calendar__week button:not([disabled])');

    expect(await journal.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
    expect(link.x + link.width).toBeLessThanOrEqual(observations.x + observations.width);
    expect(day.width).toBeGreaterThanOrEqual(minCycleDayWidth);
    if (viewportWidth >= tabletViewport.width) {
        expect(observations.x).toBeGreaterThan(calendar.x + calendar.width);
        expect(observations.y).toBeCloseTo(calendar.y, 0);
    } else {
        expect(observations.y).toBeGreaterThan(calendar.y + calendar.height);
        expect(observations.width).toBeCloseTo(calendar.width, 0);
    }
}

async function checkFastingGridAsync(grid: Locator, compactRows: number[]): Promise<void> {
    const layout = await grid.evaluate((element, threshold) => {
        const compact =
            element.getBoundingClientRect().width < threshold * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
        const rows = new Map<number, number>();
        for (const item of element.children) {
            const top = item.getBoundingClientRect().top;
            rows.set(top, (rows.get(top) ?? 0) + 1);
        }
        const clipped = Array.from(element.querySelectorAll(':scope > *, small, strong')).filter(
            node => node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1,
        );
        return { compact, rows: [...rows.values()], clipped: clipped.map(node => node.textContent) };
    }, fastingCompactWidthRem);
    expect(layout.rows).toEqual(layout.compact ? compactRows : [wideFastingColumns]);
    expect(layout.clipped).toEqual([]);
}

async function checkFastingLayoutAsync(body: Locator): Promise<void> {
    const grid = await measureAsync(body, '.fasting-redesign__lower-grid');
    const week = await measureAsync(body, '[data-tour-id="fasting-stats"]');
    const history = await measureAsync(body, '[data-tour-id="fasting-history"]');
    if (grid.width <= fastingStackedHistoryWidth) {
        expect(history.y).toBeGreaterThan(week.y + week.height);
        expect(history.width).toBeCloseTo(grid.width, 0);
    } else {
        expect(history.x).toBeGreaterThan(week.x + week.width);
        expect(history.y).toBeCloseTo(week.y, 0);
    }
    const metrics = body.locator('.fasting-redesign__summary-metrics');
    await expect(metrics.locator('strong').last()).toHaveText('Раздражительность');
    await checkFastingGridAsync(metrics, [2, 1]);
}

async function checkDiarySummaryAsync(summary: Locator, width: number): Promise<void> {
    await expect(summary.locator('.fd-ui-card')).not.toHaveAttribute('aria-busy', 'true');
    await expect(summary.locator('fd-skeleton')).toHaveCount(0);
    await expect(summary.locator('.track')).toHaveCount(diaryMacroCount);
    const toggle = summary.locator('button');
    if (width === desktopViewport.width) {
        await expect(toggle).toBeHidden();
        return;
    }

    const checkBoundsAsync = async (expanded: boolean): Promise<void> => {
        await expect(toggle).toHaveAttribute('aria-expanded', String(expanded));
        const row = await measureAsync(summary, '.balance');
        const button = await measureAsync(summary, 'button');
        expect(button.x + button.width, 'Summary toggle crosses the content edge').toBeLessThanOrEqual(row.x + row.width);
        expect(await summary.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
    };
    await checkBoundsAsync(false);
    await toggle.tap();
    await checkBoundsAsync(true);
    await toggle.tap();
    await checkBoundsAsync(false);
}

// These two screens use the default appearance with different body densities.
async function checkCardDensityAsync(body: Locator, path: string): Promise<void> {
    const selector =
        path === '/meals'
            ? 'fd-diary-summary .fd-ui-card--density-compact'
            : path === '/shopping-lists'
              ? '.shopping-list__workspace .fd-ui-card--density-relaxed'
              : null;
    if (selector === null) {
        return;
    }
    const card = body.locator(selector);
    await expect(card).toBeVisible();
    const gap = await card.evaluate(element => getComputedStyle(element).rowGap);
    expect(Number.parseFloat(gap)).toBeGreaterThan(0);
    await expect(card.locator(':scope > .fd-ui-card__content')).toHaveCSS('row-gap', gap);
    if (path === '/meals') {
        const theme = await body
            .page()
            .locator('.fd-root__viewport')
            .evaluate(element => {
                const style = getComputedStyle(element);
                return {
                    radius: style.getPropertyValue('--fd-radius-card').trim(),
                    compactGap: style.getPropertyValue('--fd-space-card-compact-gap').trim(),
                    contentGap: style.getPropertyValue('--fd-space-card-content-gap').trim(),
                };
            });
        await expect(card).toHaveCSS('border-radius', theme.radius);
        expect(gap).toBe(theme.compactGap);
        expect(await card.evaluate(element => getComputedStyle(element).getPropertyValue('--fd-space-card-content-gap').trim())).toBe(
            theme.contentGap,
        );
    }
}

async function checkLoadedPageAsync(page: Page, scenario: Scenario, viewport: typeof mobileViewport, style: string | null): Promise<void> {
    const body = page.locator('fd-page-body');
    const { path, history } = scenario;
    await checkCardDensityAsync(body, path);
    await checkRecipePreviewAsync(body, path);
    if (history !== undefined) {
        await checkHistoryAsync(body, viewport.width, style, history);
    }
    if (path === '/cycle-tracking') {
        await checkCycleLayoutAsync(body, viewport.width);
    }
    if (path === fastingPage.path) {
        await checkFastingLayoutAsync(body);
    }
    if (path === '/meal-plans') {
        await checkCatalogAsync(page, body, viewport, style);
    }
    if (path === '/meals') {
        await checkDiarySummaryAsync(body.locator('fd-diary-summary'), viewport.width);
    }
    if (path === '/lessons') {
        await checkAcademyAsync(body, viewport.width);
    }
    if (path === '/shopping-lists') {
        await checkShoppingListsAsync(body, viewport.width);
    }
}

async function loadingLandmarksAsync(body: Locator, skeleton: Locator, path: string, width: number): Promise<Locator> {
    await checkCardDensityAsync(body, path);
    await checkRecipePreviewAsync(skeleton, path);
    if (path === '/cycle-tracking') {
        await expect(skeleton.locator('.cycle-tracking__month-tiles fd-skeleton')).toHaveCount(cycleMonthTiles);
    }
    if (path === '/meals') {
        const summary = body.locator('fd-diary-summary');
        await expect(summary.locator('.fd-ui-card')).toHaveAttribute('aria-busy', 'true');
        await expect(summary.locator('button')).toHaveCount(0);
        await expect(summary.locator('.fd-skeleton').first()).toHaveCSS('animation-name', 'none');
        await expect(summary.locator('h2')).toBeVisible({ visible: width === desktopViewport.width });
        return body;
    }
    return path === '/weekly-check-in' ? body : skeleton;
}

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

for (const style of ['modern', 'classic']) {
    test(`/profile cover reaches the card edges (${style})`, async ({ page }) => {
        await prepareSessionAsync(page, { path: '/profile', sections: [] }, style);
        await page.goto('/profile');
        const cover = page.locator('fd-profile-cover');
        await expect(cover.locator('.cover')).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-ui-style', style);
        for (const viewport of viewportsWithTablet) {
            await page.setViewportSize(viewport);
            await checkFlushCardAsync(cover);
        }
    });

    test(`/fasting mode choices follow the available width (${style})`, async ({ page }) => {
        const scenario = { ...fastingPage, sections: [] };
        await prepareSessionAsync(page, scenario, style);
        await routeScenarioResponseAsync(page, scenario);
        await page.goto(scenario.path);
        const modes = page.locator('fd-fasting-mode-cards');
        await expect(modes.locator('[data-mode]')).toHaveCount(wideFastingColumns);
        await expect(page.locator('html')).toHaveAttribute('data-ui-style', style);
        for (const viewport of viewportsWithTablet) {
            await page.setViewportSize(viewport);
            await checkWidthAsync(page);
            await checkFastingGridAsync(modes, [1, 1, 1]);
        }
    });
}

function scenarioViewports(scenario: Scenario): typeof viewports {
    if (scenario.path === '/meals') {
        return diaryViewports;
    }
    if (scenario.path === '/cycle-tracking') {
        return cycleViewports;
    }
    return scenario.path === '/dashboard' ? dashboardViewports : viewportsWithTablet;
}

const layouts = scenarios.flatMap(scenario => {
    const styles = ['modern', 'classic'];
    const sizes = scenarioViewports(scenario);
    return styles.flatMap(uiStyle => sizes.map(viewport => ({ scenario, uiStyle, viewport })));
});

for (const { scenario, uiStyle, viewport } of layouts) {
    test.describe(() => {
        if (usesRussianTouchLayout(scenario)) {
            test.use({
                timezoneId: 'UTC',
                hasTouch: viewport.width <= wideTabletViewport.width,
                deviceScaleFactor: viewport.width === mobileViewport.width ? 2 : 1,
            });
        }
        const suffix = ` (${uiStyle}${scenario.history !== undefined ? ', with records' : ''})`;
        test(`loading layout matches ${scenario.path} at ${viewport.width}px${suffix}`, async ({ page }) => {
            await page.setViewportSize(viewport);
            await prepareSessionAsync(page, scenario, uiStyle);
            let release!: () => void;
            const pending = new Promise<void>(resolve => {
                release = resolve;
            });
            await routeScenarioResponseAsync(page, scenario, pending);

            const skeleton = page.locator(
                scenario.path === '/weekly-check-in' ? '.overview-loader' : 'fd-page-skeleton:not(fd-diary-plan *)',
            );
            const body = page.locator('fd-page-body');
            const before: Array<{ section: Section; placeholder: Bounds | null }> = [];
            let quickAdd: Bounds | null = null;
            let mealLabelInset: number | null = null;
            try {
                await page.goto(scenario.path, { waitUntil: 'domcontentloaded' });
                await expect(skeleton).toBeVisible();
                await expect(skeleton).toHaveAttribute('role', 'status');
                await expect(skeleton.locator('.page-skeleton')).toHaveAttribute('aria-hidden', 'true');
                await expect(skeleton.locator('.page-skeleton')).toHaveCSS('animation-name', 'none');
                await expect(skeleton.locator('.fd-skeleton').first()).toHaveCSS('animation-name', 'none');
                await expect(skeleton.locator('button, input, select, textarea, a[href], [tabindex="0"]')).toHaveCount(0);
                await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
                if (scenario.path !== '/dashboard') {
                    await expect(
                        skeleton.and(
                            body.locator(
                                '.fd-ui-card[aria-busy="true"] > .fd-ui-card__content[inert][aria-hidden="true"] fd-page-skeleton',
                            ),
                        ),
                    ).toHaveCount(1);
                }
                await checkWidthAsync(page);
                const landmarks = await loadingLandmarksAsync(body, skeleton, scenario.path, viewport.width);
                if (scenario.path === '/dashboard') {
                    quickAdd = await startMealDraftAsync(body);
                    await checkMeasurementHeadingsAsync(skeleton);
                    await checkAdvicePlaceholderAsync(skeleton);
                    const meals = skeleton.locator('[data-skeleton="meals"]');
                    const label = await measureAsync(meals, '.meal > fd-skeleton:nth-child(2)');
                    const list = await measureAsync(meals, '.meals');
                    mealLabelInset = label.x - list.x;
                }
                for (const section of scenario.sections) {
                    before.push({
                        section,
                        placeholder: await measurePlaceholderAsync(landmarks, section, viewport.width),
                    });
                }
            } finally {
                release();
            }
            await expect(skeleton).toHaveCount(0);
            await checkWidthAsync(page);
            if (quickAdd !== null) {
                await checkMealDraftAsync(body, quickAdd);
            }
            if (mealLabelInset !== null) {
                const label = await measureAsync(body, '.meal-timeline__list .meals-preview__placeholder-text');
                const list = await measureAsync(body, '.meal-timeline__list');
                expect(Math.abs(label.x - list.x - mealLabelInset), 'Meal label shift after loading').toBeLessThanOrEqual(1);
            }
            for (const { section, placeholder } of before) {
                await checkSectionAsync(body, section, placeholder);
            }
            await checkLoadedPageAsync(page, scenario, viewport, uiStyle);
        });
    });
}

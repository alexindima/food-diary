import type { EnabledFeaturesHttpResponse } from '../../src/app/shared/api/sdk/generated/model/enabled-features-http-response';
import type { PlannedIngredientHttpResponse } from '../../src/app/shared/api/sdk/generated/model/planned-ingredient-http-response';
import type { UserHttpResponse } from '../../src/app/shared/api/sdk/generated/model/user-http-response';
import type { ShoppingListOverview } from '../../src/app/shared/models/shopping-list.data';
import type { WaistHistoryPageSummary } from '../../src/app/shared/models/waist-entry.data';
import type { WeightHistoryPageSummary } from '../../src/app/shared/models/weight-entry.data';
import { consentingPrivacyFixture, userFixture } from '../../src/testing/api-fixtures.ts';
import { fixtureUuid, jsonFixture, type OpenApiFixtures } from './openapi-fixtures.mjs';

const HTTP_NO_CONTENT_STATUS = 204;
type ClientApiMock = {
    method?: 'PUT' | 'POST';
    path: string;
    createResponse: () => unknown;
};

export const TEST_IMAGE_URLS = [
    createSvgDataUrl('#f97316', '1'),
    createSvgDataUrl('#22c55e', '2'),
    createSvgDataUrl('#0ea5e9', '3'),
    createSvgDataUrl('#a855f7', '4'),
] as const;
export const CLIENT_API_MOCKS: readonly ClientApiMock[] = [
    { method: 'POST', path: '/marketing/attribution-events', createResponse: () => null },
    { method: 'POST', path: '/users/activity', createResponse: () => null },
    { method: 'PUT', path: '/recommendations/bbc948ab-4f01-5f7b-bc57-ad66195674ef/read', createResponse: () => null },
    { method: 'POST', path: '/lessons/555f41d3-cf0b-5793-8bf0-3aba16050966/read', createResponse: () => null },
    { path: '/open-food-facts/products', createResponse: () => [] },
    { path: '/weight-entries', createResponse: () => [] },
    { path: '/weight-entries/latest', createResponse: () => null },
    { path: '/waist-entries', createResponse: () => [] },
    { path: '/waist-entries/latest', createResponse: () => null },
    { path: '/products/suggestions', createResponse: () => [] },
    { path: '/favorite-meals/check/e09f5f5f-a5d9-5af4-8045-2946ea17eb0d', createResponse: () => false },
    { path: '/users/privacy', createResponse: consentingPrivacyFixture },
    { path: '/users/info', createResponse: createUser },
    { path: '/users/overview', createResponse: createUserOverview },
    { path: '/features', createResponse: createEnabledFeatures },
    { path: '/auth/sessions', createResponse: () => [] },
    { path: '/auth/facebook/configuration', createResponse: () => ({ enabled: false }) },
    { path: '/auth/facebook/status', createResponse: () => ({ enabled: false, linked: false }) },
    { path: '/auth/passkeys', createResponse: () => [] },
    { path: '/billing/overview', createResponse: createBillingOverview },
    { path: '/recipes/explore', createResponse: createEmptyProductsPage },
    { path: '/recipes/public', createResponse: createEmptyProductsPage },
    { path: '/recipes/public/categories', createResponse: () => [] },
    {
        path: '/recipes/overview',
        createResponse: () => ({ recentItems: [], allRecipes: createEmptyProductsPage(), favoriteItems: [], favoriteTotalCount: 0 }),
    },
    { path: '/favorite-recipes/page', createResponse: createEmptyProductsPage },
    { path: '/meal-plans', createResponse: createEmptyProductsPage },
    { path: '/meal-plans/active', createResponse: () => null },
    { path: '/shopping-lists/overview', createResponse: createShoppingListsOverview },
    {
        path: '/lessons',
        createResponse: () => ({
            items: [],
            availableCategories: [],
            categoryProgress: [],
            nextLesson: null,
            page: 1,
            pageSize: 20,
            totalCount: 0,
            totalPages: 0,
            readLessonCount: 0,
            totalLessonCount: 0,
        }),
    },
    { path: '/statistics/summary', createResponse: () => ({ nutrition: [], weight: [], waist: [], days: [] }) },
    { path: '/weight-entries/page-summary', createResponse: createWeightHistoryPageSummary },
    { path: '/waist-entries/page-summary', createResponse: createWaistHistoryPageSummary },
    { path: '/dashboard', createResponse: createDashboardSnapshot },
    { path: '/meals/overview', createResponse: createMealsOverview },
    { path: '/fasting/overview', createResponse: createFastingOverview },
    { path: '/cycles/privacy', createResponse: () => null },
    { path: '/cycles/current', createResponse: () => null },
    { path: '/tdee', createResponse: createTdeeInsight },
    { path: '/usda/daily-micronutrients', createResponse: createDailyMicronutrients },
    { path: '/notifications/overview', createResponse: () => ({ items: [], unreadCount: 2 }) },
    { path: '/notifications/unread-count', createResponse: () => ({ count: 2 }) },
    { path: '/notifications', createResponse: () => [] },
    {
        path: '/goals',
        createResponse: () => ({ dailyCalorieTarget: 1900, calorieCyclingEnabled: false, revision: 'goals-v1' }),
    },
    { path: '/weekly-goals', createResponse: () => null },
    { path: '/weekly-check-in', createResponse: createEmptyWeeklyCheckIn },
    { path: '/weekly-check-in/analyses', createResponse: () => ({ weeks: [] }) },
    {
        path: '/gamification',
        createResponse: () => ({ currentStreak: 0, longestStreak: 0, totalMealsLogged: 0, healthScore: 0, weeklyAdherence: 0, badges: [] }),
    },
    {
        path: '/dietologist/invitations/822dbe9e-71d7-5da5-b6f0-40ac2dc168bf/current-user',
        createResponse: createDietologistInvitation,
    },
    { path: '/client-tasks', createResponse: () => [] },
    { path: '/client-tasks/plan', createResponse: () => ({ nearest: null, hasTasks: false, undated: [], scheduled: [] }) },
    {
        path: '/dietologist/relationship',
        createResponse: () => ({
            invitationId: 'ac528092-46df-4832-954f-b6b11c2613a8',
            status: 'Accepted',
            createdAtUtc: '2026-04-10T10:00:00.000Z',
            expiresAtUtc: '2026-04-17T10:00:00.000Z',
            acceptedAtUtc: '2026-04-12T10:00:00.000Z',
            dietologistUserId: 'f08a06d9-18ee-54ab-b5a1-a8a56a50c061',
            permissions: {
                shareProfile: true,
                shareMeals: true,
                shareStatistics: true,
                shareWeight: true,
                shareWaist: true,
                shareGoals: true,
                shareHydration: true,
                shareFasting: true,
            },
        }),
    },
    {
        path: '/recommendations/bbc948ab-4f01-5f7b-bc57-ad66195674ef/comments',
        createResponse: createEmptyProductsPage,
    },
    { path: '/recommendations', createResponse: createRecommendations },
    { path: '/favorite-products/page', createResponse: createEmptyProductsPage },
    { path: '/products/overview', createResponse: createProductsOverview },
    { path: '/products/recent', createResponse: () => [] },
    { path: '/products', createResponse: createProductsPage },
    { path: '/products/bd8133e3-7167-5e38-9214-f975aac717db', createResponse: createOwnedProduct },
    {
        path: '/meals/e09f5f5f-a5d9-5af4-8045-2946ea17eb0d',
        createResponse: () => createMeal('e09f5f5f-a5d9-5af4-8045-2946ea17eb0d', '2026-04-19T18:00:00Z', []),
    },
    { path: '/meal-plans/6f104c24-8a57-5f35-b5d3-63d2c4dc1ba3', createResponse: createMealPlanDetail },
    {
        path: '/meal-plans/6f104c24-8a57-5f35-b5d3-63d2c4dc1ba3/shopping-list',
        createResponse: (): PlannedIngredientHttpResponse[] => [{ name: 'Greek yogurt', amount: 180, unit: 'G' }],
    },
    { path: '/lessons/555f41d3-cf0b-5793-8bf0-3aba16050966', createResponse: createLessonDetail },
    { path: '/recipes/aedb763f-4093-57d4-a1d3-6e7683dfef48', createResponse: createOwnedRecipe },
    { path: '/dietologist/clients/attention', createResponse: () => [] },
    { path: '/dietologist/clients', createResponse: createDietologistClients },
    {
        path: '/dietologist/clients/df5c8427-d6a2-5bf0-94cf-de5001707c03',
        createResponse: () => ({
            client: createDietologistClients()[0],
            calendarToday: '2026-04-19',
            timeZoneId: 'UTC',
            signals: [],
            openTaskCount: 0,
            completedTaskCount: 0,
        }),
    },
    { path: '/dietologist/recommendation-templates', createResponse: () => [] },
    {
        path: '/dietologist/clients/df5c8427-d6a2-5bf0-94cf-de5001707c03/dashboard',
        createResponse: createDashboardSnapshot,
    },
    {
        path: '/dietologist/clients/df5c8427-d6a2-5bf0-94cf-de5001707c03/goals',
        createResponse: () => ({ id: 'df5c8427-d6a2-5bf0-94cf-de5001707c03' }),
    },
    {
        path: '/dietologist/clients/df5c8427-d6a2-5bf0-94cf-de5001707c03/recommendations',
        createResponse: () => [],
    },
    { path: '/dietologist/clients/df5c8427-d6a2-5bf0-94cf-de5001707c03/tasks', createResponse: () => [] },
];

export function createClientApiResponse(
    contract: OpenApiFixtures,
    method: string,
    pathname: string,
): ReturnType<typeof jsonFixture> | { status: typeof HTTP_NO_CONTENT_STATUS } {
    const path = pathname.replace(/\/$/u, '');
    const mock = CLIENT_API_MOCKS.find(item => (item.method ?? 'GET') === method && path === `/api/v1${item.path}`);
    if (mock === undefined) {
        throw new Error(`Undeclared client scenario: ${method} ${path}`);
    }

    const body = mock.createResponse();
    if (body === null) {
        contract.assertResponse(method, path, HTTP_NO_CONTENT_STATUS, undefined);
        return { status: HTTP_NO_CONTENT_STATUS };
    }
    return jsonFixture(contract, method, path, body);
}

export function createEnabledFeatures(): EnabledFeaturesHttpResponse {
    return { enabledFeatures: [] };
}

export function createDashboardSnapshot(): Record<string, unknown> {
    return {
        date: '2026-04-19T00:00:00.000Z',
        dateTo: '2026-04-19T00:00:00.000Z',
        dailyGoal: 1900,
        weeklyCalorieGoal: 13300,
        statistics: {
            totalCalories: 820,
            averageProteins: 60,
            averageFats: 28,
            averageCarbs: 82,
            averageFiber: 14,
            proteinGoal: 120,
            fatGoal: 60,
            carbGoal: 180,
            fiberGoal: 30,
        },
        weeklyCalories: [],
        weight: {
            latest: { date: '2026-04-18T00:00:00.000Z', weightKg: 72.4 },
            previous: { date: '2026-04-11T00:00:00.000Z', weightKg: 72.9 },
            desiredWeightKg: 68,
        },
        waist: {
            latest: { date: '2026-04-18T00:00:00.000Z', circumferenceCm: 81 },
            previous: { date: '2026-04-11T00:00:00.000Z', circumferenceCm: 82 },
            desiredWaistCm: 76,
        },
        meals: {
            items: [],
            total: 0,
        },
        hydration: {
            dateUtc: '2026-04-19T00:00:00.000Z',
            goalMl: 2200,
            totalMl: 800,
        },
        advice: {
            id: '66190b71-23ca-526a-80f4-b21129c72ceb',
            locale: 'en',
            value: 'Good start for the day.',
            weight: 1,
        },
        currentFastingSession: null,
        weightTrend: [],
        waistTrend: [],
        dashboardLayout: null,
        caloriesBurned: 250,
    };
}

export function createUser(): UserHttpResponse {
    return userFixture({ firstName: 'Alex' });
}

export function createUserOverview(): Record<string, unknown> {
    return {
        user: createUser(),
        notificationPreferences: {
            pushNotificationsEnabled: true,
            mealReminderEnabled: false,
            mealReminderMinuteOfDay: 1200,
            weightReminderEnabled: false,
            weightReminderMinuteOfDay: 540,
            weightReminderIsoDayOfWeek: 7,
            fastingPushNotificationsEnabled: true,
            socialPushNotificationsEnabled: false,
            fastingCheckInReminderHours: 4,
            fastingCheckInFollowUpReminderHours: 2,
        },
        webPushSubscriptions: [],
        dietologistRelationship: null,
    };
}

export function createBillingOverview(): Record<string, unknown> {
    return {
        isPremium: false,
        subscriptionStatus: null,
        plan: null,
        subscriptionProvider: null,
        currentPeriodStartUtc: null,
        currentPeriodEndUtc: null,
        nextBillingAttemptUtc: null,
        cancelAtPeriodEnd: false,
        renewalEnabled: false,
        manageBillingAvailable: false,
        premiumTrialStartUtc: null,
        premiumTrialEndUtc: null,
        premiumTrialActive: false,
        premiumTrialUsed: false,
        canStartPremiumTrial: true,
        provider: 'Paddle',
        paddleClientToken: null,
        availableProviders: [],
    };
}

export function createFastingOverview(): Record<string, unknown> {
    return {
        currentSession: null,
        stats: {
            totalCompleted: 0,
            currentStreak: 0,
            averageDurationHours: 0,
            completionRateLast30Days: 0,
            checkInRateLast30Days: 0,
            lastCheckInAtUtc: null,
            topSymptom: null,
        },
        insights: { alerts: [], insights: [] },
        history: { data: [], page: 1, limit: 10, totalPages: 0, totalItems: 0 },
    };
}

function createShoppingListsOverview(): ShoppingListOverview {
    return { selectedList: null, lists: { items: [], hasMore: false, nextPage: null } };
}

function createWeightHistoryPageSummary(): WeightHistoryPageSummary {
    return {
        latest: null,
        entries: [],
        summary: [],
        heightCm: 175,
        goal: { desiredWeightKg: null, startWeightKg: null, startedAtUtc: null },
        goalHistory: [],
    };
}

function createWaistHistoryPageSummary(): WaistHistoryPageSummary {
    return {
        latest: null,
        entries: [],
        summary: [],
        heightCm: 175,
        goal: { desiredWaistCm: null, startWaistCm: null, startedAtUtc: null },
        goalHistory: [],
    };
}

export function createTdeeInsight(): Record<string, unknown> {
    return {
        estimatedTdee: 2100,
        adaptiveTdee: 2050,
        bmr: 1500,
        suggestedCalorieTarget: 1900,
        currentCalorieTarget: 1900,
        weightTrendPerWeek: -0.2,
        confidence: 'medium',
        dataDaysUsed: 14,
        goalAdjustmentHint: null,
    };
}

function createDailyMicronutrients(): Record<string, unknown> {
    return {
        date: '2026-04-19T00:00:00.000Z',
        linkedProductCount: 0,
        totalProductCount: 0,
        nutrients: [],
        healthScores: null,
    };
}

export function createRecommendations(isRead = false): Array<Record<string, unknown>> {
    return [
        {
            id: 'bbc948ab-4f01-5f7b-bc57-ad66195674ef',
            dietologistUserId: 'f08a06d9-18ee-54ab-b5a1-a8a56a50c061',
            dietologistFirstName: 'Ada',
            dietologistLastName: 'Lovelace',
            text: 'Add a protein source to breakfast.',
            isRead,
            createdAtUtc: '2026-05-01T10:00:00.000Z',
            readAtUtc: isRead ? '2026-05-01T10:05:00.000Z' : null,
        },
    ];
}

export function createMealsOverview(): Record<string, unknown> {
    return {
        allMeals: {
            data: [
                createMeal('e09f5f5f-a5d9-5af4-8045-2946ea17eb0d', '2026-05-07T20:40:00.000Z', [
                    createMealItem(
                        '59eb5058-fad0-5149-9704-7e7189d59a77',
                        'e09f5f5f-a5d9-5af4-8045-2946ea17eb0d',
                        'Carrots',
                        TEST_IMAGE_URLS[0],
                    ),
                    createMealItem(
                        '1f288054-1243-58a3-8f3b-6c90f747c70f',
                        'e09f5f5f-a5d9-5af4-8045-2946ea17eb0d',
                        'Rice',
                        TEST_IMAGE_URLS[1],
                    ),
                    createMealItem(
                        'f580a7f6-fded-542a-b332-ecf7cf4be886',
                        'e09f5f5f-a5d9-5af4-8045-2946ea17eb0d',
                        'Salad',
                        TEST_IMAGE_URLS[2],
                    ),
                    createMealItem(
                        '388876ba-f6d0-5116-8590-b6c091dc648d',
                        'e09f5f5f-a5d9-5af4-8045-2946ea17eb0d',
                        'Soup',
                        TEST_IMAGE_URLS[3],
                    ),
                ]),
                createMeal('37cb02e4-3010-59a4-a1fd-0122bf12ada9', '2026-05-07T15:38:00.000Z', [
                    createMealItem(
                        '8bd2d9c8-8e63-5be9-96a7-7d27fd4799e0',
                        '37cb02e4-3010-59a4-a1fd-0122bf12ada9',
                        'Rice',
                        TEST_IMAGE_URLS[1],
                    ),
                    createMealItem(
                        'f9547e99-ff3d-5095-a4fb-eb83131d3d25',
                        '37cb02e4-3010-59a4-a1fd-0122bf12ada9',
                        'Salad',
                        TEST_IMAGE_URLS[2],
                    ),
                ]),
            ],
            page: 1,
            limit: 20,
            totalPages: 1,
            totalItems: 2,
        },
        favoriteItems: [],
        favoriteTotalCount: 0,
    };
}

export function createMeal(id: string, date: string, items: unknown[]): Record<string, unknown> {
    return {
        id,
        date,
        mealType: 'Dinner',
        comment: null,
        imageUrl: null,
        imageAssetId: null,
        totalCalories: 905,
        totalProteins: 58,
        totalFats: 45,
        totalCarbs: 66,
        totalFiber: 5,
        totalAlcohol: 0,
        isNutritionAutoCalculated: true,
        manualCalories: null,
        manualProteins: null,
        manualFats: null,
        manualCarbs: null,
        manualFiber: null,
        manualAlcohol: null,
        preMealSatietyLevel: 0,
        postMealSatietyLevel: 0,
        qualityScore: 34,
        qualityGrade: 'yellow',
        isFavorite: false,
        favoriteMealId: null,
        items,
        aiSessions: [],
    };
}

export function createMealItem(id: string, mealId: string, productName: string, productImageUrl: string): Record<string, unknown> {
    return {
        id,
        mealId,
        amount: 100,
        productId: fixtureUuid(`${id}-product`),
        productName,
        productImageUrl,
        productBaseUnit: 'G',
        productBaseAmount: 100,
        productCaloriesPerBase: 100,
        productProteinsPerBase: 10,
        productFatsPerBase: 5,
        productCarbsPerBase: 15,
        productFiberPerBase: 2,
        productAlcoholPerBase: 0,
    };
}

function createSvgDataUrl(color: string, label: string): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><rect width="160" height="160" fill="${color}"/><text x="80" y="94" text-anchor="middle" font-family="Arial" font-size="48" font-weight="700" fill="white">${label}</text></svg>`;
    return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

function createEmptyProductsPage(): Record<string, unknown> {
    return {
        data: [],
        page: 1,
        limit: 20,
        totalPages: 0,
        totalItems: 0,
    };
}

function createEmptyWeeklyCheckIn(): Record<string, unknown> {
    const week = {
        totalCalories: 0,
        avgDailyCalories: 0,
        avgProteins: 0,
        avgFats: 0,
        avgCarbs: 0,
        mealsLogged: 0,
        daysLogged: 0,
        totalHydrationMl: 0,
        avgDailyHydrationMl: 0,
    };
    return {
        thisWeek: week,
        lastWeek: week,
        trends: { calorieChange: 0, proteinChange: 0, fatChange: 0, carbChange: 0, hydrationChange: 0, mealsLoggedChange: 0 },
        suggestions: [],
    };
}

export function createOwnedProduct(): Record<string, unknown> {
    return {
        id: 'bd8133e3-7167-5e38-9214-f975aac717db',
        name: 'Greek yogurt',
        brand: 'Food Diary',
        baseUnit: 'G',
        baseAmount: 100,
        defaultPortionAmount: 100,
        caloriesPerBase: 95,
        proteinsPerBase: 10,
        fatsPerBase: 4,
        carbsPerBase: 5,
        fiberPerBase: 0,
        alcoholPerBase: 0,
        usageCount: 0,
        visibility: 'Private',
        createdAt: '2026-04-19T00:00:00Z',
        isOwnedByCurrentUser: true,
        qualityScore: 80,
        qualityGrade: 'green',
    };
}

function createProductsPage(): Record<string, unknown> {
    return {
        data: [
            {
                ...createOwnedProduct(),
                imageUrl: null,
                imageAssetId: null,
            },
        ],
        page: 1,
        limit: 20,
        totalPages: 1,
        totalItems: 1,
    };
}

function createProductsOverview(): Record<string, unknown> {
    return {
        allProducts: createProductsPage(),
        recentItems: [],
        favoriteItems: [],
        favoriteTotalCount: 0,
    };
}

function createMealPlanDetail(): Record<string, unknown> {
    return {
        id: '6f104c24-8a57-5f35-b5d3-63d2c4dc1ba3',
        name: 'Balanced week',
        description: 'A repeatable seven-day plan for deterministic visual checks.',
        dietType: 'Balanced',
        durationDays: 7,
        targetCaloriesPerDay: 1900,
        isCurated: true,
        days: [
            {
                id: 'c3b6f102-3c01-5a43-a7f9-d098065933bb',
                dayNumber: 1,
                meals: [
                    {
                        id: '2c74670d-4422-5754-ae0e-98a9c811ac22',
                        mealType: 'Breakfast',
                        recipeId: 'aedb763f-4093-57d4-a1d3-6e7683dfef48',
                        recipeName: 'Greek yogurt breakfast',
                        servings: 1,
                        calories: 420,
                        proteins: 32,
                        fats: 12,
                        carbs: 46,
                    },
                ],
            },
        ],
    };
}

function createLessonDetail(): Record<string, unknown> {
    return {
        id: '555f41d3-cf0b-5793-8bf0-3aba16050966',
        title: 'Build a balanced plate',
        content: 'Use vegetables, protein, and whole grains as a practical starting point.',
        summary: 'A simple composition guide.',
        category: 'NutritionBasics',
        categoryLabel: 'Nutrition basics',
        difficulty: 'Beginner',
        estimatedReadMinutes: 4,
        isRead: false,
    };
}

export function createOwnedRecipe(): Record<string, unknown> {
    return {
        id: 'aedb763f-4093-57d4-a1d3-6e7683dfef48',
        name: 'Roasted vegetable bowl',
        description: 'A deterministic recipe used for edit-flow checks.',
        comment: null,
        category: 'main_courses',
        imageUrl: null,
        imageAssetId: null,
        prepTime: 15,
        cookTime: 30,
        servings: 2,
        visibility: 'Private',
        usageCount: 0,
        createdAt: '2026-07-01T10:00:00.000Z',
        isOwnedByCurrentUser: true,
        qualityScore: 85,
        qualityGrade: 'green',
        totalCalories: 640,
        totalProteins: 24,
        totalFats: 18,
        totalCarbs: 92,
        totalFiber: 16,
        totalAlcohol: 0,
        isNutritionAutoCalculated: true,
        manualCalories: null,
        manualProteins: null,
        manualFats: null,
        manualCarbs: null,
        manualFiber: null,
        manualAlcohol: null,
        isFavorite: false,
        favoriteRecipeId: null,
        steps: [
            {
                id: '6ba2ae62-7503-5cd0-9886-14e3f6d37f88',
                stepNumber: 1,
                title: 'Roast the vegetables',
                instruction: 'Roast until tender and lightly browned.',
                imageUrl: null,
                imageAssetId: null,
                ingredients: [],
            },
        ],
    };
}

function createDietologistClients(): Array<Record<string, unknown>> {
    return [
        {
            userId: 'df5c8427-d6a2-5bf0-94cf-de5001707c03',
            invitationId: 'ac528092-46df-4832-954f-b6b11c2613a8',
            email: 'client@example.test',
            firstName: 'Taylor',
            lastName: 'Example',
            profileImage: null,
            birthDate: '1992-04-12T00:00:00Z',
            gender: 'Other',
            heightCm: 172,
            activityLevel: 'Moderate',
            permissions: {
                shareProfile: true,
                shareMeals: true,
                shareStatistics: true,
                shareWeight: true,
                shareWaist: true,
                shareGoals: true,
                shareHydration: true,
                shareFasting: true,
            },
            acceptedAtUtc: '2026-07-01T10:00:00.000Z',
        },
    ];
}

function createDietologistInvitation(): Record<string, unknown> {
    return {
        invitationId: '822dbe9e-71d7-5da5-b6f0-40ac2dc168bf',
        clientUserId: 'df5c8427-d6a2-5bf0-94cf-de5001707c03',
        clientEmail: 'client@example.test',
        clientFirstName: 'Taylor',
        clientLastName: 'Example',
        status: 'Pending',
        createdAtUtc: '2026-07-01T10:00:00.000Z',
        expiresAtUtc: '2026-07-08T10:00:00.000Z',
    };
}

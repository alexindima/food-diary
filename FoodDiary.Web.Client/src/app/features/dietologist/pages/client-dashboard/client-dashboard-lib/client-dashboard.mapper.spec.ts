import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import type { MealResponseDto } from '../../../../../shared/models/meal.data';
import { calendarDate, utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { getClientTitle } from '../../../lib/client-title';
import { createClientValueFormatting } from '../../../lib/client-value-formatting';
import type { DietologistDashboardSnapshot } from '../../../lib/dietologist-dashboard.data';
import { createClient } from '../../clients/dietologist-clients-lib/dietologist-clients.test-data';
import {
    buildBodyTiles,
    buildClientDashboardSections,
    buildClientProfileChips,
    buildClientProfileDetails,
    buildFastingView,
    buildGoalTiles,
    buildHydrationView,
    buildMealViews,
    buildNutritionTiles,
    buildRecommendationViews,
    buildWaistView,
    buildWeightView,
} from './client-dashboard.mapper';
import { recommendationLinkOptions } from './client-dashboard-forms';
import { diaryMeals } from './client-diary-meals';
import { clientNutrients } from './client-nutrition-summary';

const EXPECTED_METRIC_TILE_COUNT = 4;
const PRODUCT_FRACTION = 0.25;
const RECIPE_FRACTION = 0.75;
const AI_FRACTION = 37.51234;

describe('client dashboard mapper', () => {
    it('does not show empty metric groups or divide by a target displayed as zero', () => {
        expect(buildNutritionTiles(null)).toEqual([]);
        expect(buildBodyTiles(null)).toEqual([]);
        expect(buildGoalTiles(null)).toEqual([]);
        const snapshot = createDashboardSnapshot() as DietologistDashboardSnapshot;
        const nutrients = clientNutrients(
            snapshot,
            { id: createClient().userId, proteinTarget: PRODUCT_FRACTION },
            createClientValueFormatting('en', key => key),
            { shareGoals: true, hasMeals: true },
        );
        expect(nutrients[0]).toMatchObject({ progress: null, excess: 0 });
    });
    it('shows unread status and clips a long linked recommendation without splitting its emoji', () => {
        const previewLength = 84;
        const advice = {
            id: entityId<'recommendation'>('long'),
            dietologistUserId: entityId<'user'>('author'),
            dietologistFirstName: null,
            dietologistLastName: null,
            text: '🍏'.repeat(previewLength + 1),
            canComment: true,
            isRead: false,
            readAtUtc: null,
            createdAtUtc: createClient().acceptedAtUtc,
        };
        expect(buildRecommendationViews([advice])[0]?.statusKey).toBe('DIETOLOGIST.CLIENT_DASHBOARD.RECOMMENDATIONS.UNREAD');
        expect(recommendationLinkOptions([advice], 'en', 'None')[1]?.label).toContain(`${'🍏'.repeat(previewLength)}…`);
    });
});
describe('Client profile permissions', () => {
    it('handles a Telegram-only profile without name or email', () => {
        const client = createClient({ firstName: null, lastName: null, email: null });
        expect(getClientTitle(client)).toBeNull();
        expect(buildClientProfileDetails(client).find(detail => detail.labelKey.endsWith('.EMAIL'))?.value).toBe('-');
    });

    it('resolves title from full name or email fallback', () => {
        expect(getClientTitle(createClient({ firstName: 'Alex', lastName: 'Ivanov' }))).toBe('Alex Ivanov');
        expect(getClientTitle(createClient({ firstName: null, lastName: null, email: 'client@example.com' }))).toBe('client@example.com');
    });

    it('returns profile chips only when profile sharing is enabled', () => {
        expect(buildClientProfileChips(createClient())).toEqual(['180 cm', 'Male', 'Moderate']);
        expect(buildClientProfileChips(createClient({ permissions: { ...createClient().permissions, shareProfile: false } }))).toEqual([]);
    });

    it('returns profile details only when profile sharing is enabled', () => {
        expect(buildClientProfileDetails(createClient()).map(detail => detail.value)).toContain('client@example.com');
        expect(buildClientProfileDetails(createClient({ permissions: { ...createClient().permissions, shareProfile: false } }))).toEqual(
            [],
        );
    });

    it('keeps the shared birth date and shows placeholders for omitted profile fields', () => {
        const client = createClient({
            email: null,
            heightCm: null,
            gender: null,
            activityLevel: null,
            birthDate: calendarDate('1987-08-14'),
        });

        expect(buildClientProfileDetails(client).map(detail => detail.value)).toEqual(['-', '-', '-', '-', '1987-08-14']);
        expect(buildClientDashboardSections(null)).toEqual([]);
    });

    it('returns sections matching shared permissions', () => {
        const sections = buildClientDashboardSections(createClient());

        expect(sections.map(section => section.titleKey)).toEqual([
            'DIETOLOGIST.CLIENT_DASHBOARD.SECTIONS.PROFILE_TITLE',
            'DIETOLOGIST.CLIENT_DASHBOARD.SECTIONS.MEALS_TITLE',
        ]);
    });

    it('builds metric tiles from dashboard and goals', () => {
        const snapshot = {
            statistics: {
                totalCalories: 1234,
                averageProteins: 82,
                averageFats: 44,
                averageCarbs: 151,
                averageFiber: 21,
            },
            weight: { latest: { weightKg: 73 } },
            waist: { latest: { circumferenceCm: 84 } },
            hydration: { totalMl: 1500 },
            meals: { total: 4 },
        };

        expect(buildNutritionTiles(snapshot as never)[0]).toEqual({
            labelKey: 'DIETOLOGIST.CLIENT_DASHBOARD.METRICS.CALORIES',
            value: '1234 kcal',
        });
        expect(buildBodyTiles(snapshot as never).map(tile => tile.value)).toEqual(['73 kg', '84 cm', '1500 ml', '4']);
        expect(buildBodyTiles(snapshot as never, createClient().permissions).map(tile => tile.value)).toEqual(['4']);
        expect(buildGoalTiles({ id: entityId<'user'>('client-1'), dailyCalorieTarget: 1800 })).toHaveLength(EXPECTED_METRIC_TILE_COUNT);
    });
});

describe('client dashboard wire projection', () => {
    it.each(['ru', 'en'])('preserves consumed quantity precision and excludes rejected suggestions in %s', language => {
        const snapshot = {
            meals: {
                items: [
                    {
                        id: entityId<'meal'>('meal-fractions'),
                        mealType: 'Lunch',
                        date: utcInstant('2026-10-12T12:30:00Z'),
                        totalCalories: 213,
                        totalProteins: 10,
                        totalFats: 5,
                        totalCarbs: 40,
                        items: [
                            { productName: 'Piece', productBaseUnit: 'Pcs', amount: PRODUCT_FRACTION },
                            { recipeName: 'Recipe', recipeId: 'recipe-1', amount: RECIPE_FRACTION },
                        ],
                        aiSessions: [
                            {
                                items: [
                                    { id: 'local', nameLocal: 'Рис', nameEn: 'Rice', amount: 1, unit: 'g', resolution: 'Accepted' },
                                    { id: 'ai-accepted', nameEn: 'Oats', amount: AI_FRACTION, unit: 'g', resolution: 'Accepted' },
                                    {
                                        id: 'ai-rejected',
                                        nameEn: 'Rejected egg',
                                        amount: PRODUCT_FRACTION,
                                        unit: 'pcs',
                                        resolution: 'Rejected',
                                    },
                                ],
                            },
                        ],
                    },
                ],
            },
        };
        const formatting = createClientValueFormatting(language, key => key);
        const ingredients = diaryMeals(createClient(), snapshot.meals.items as never, language, key => key)[0]?.ingredients;
        expect(ingredients?.map(item => item.name)).toContain('Рис');
        expect(ingredients?.map(item => item.name)).toContain('Oats');
        expect(ingredients?.map(item => item.name)).not.toContain('Rejected egg');
        const view = requiredItem(
            buildMealViews(snapshot as never, formatting, key => key, language),
            0,
        );
        const separator = language === 'ru' ? ',' : '.';
        expect(view.itemSummary).toContain(`0${separator}25`);
        expect(view.itemSummary).toContain(`0${separator}75`);
        expect(view.itemSummary).toContain(`37${separator}51234`);
        expect(view.itemSummary).not.toContain('Rejected egg');
    });
    it('renders product and recipe names from the actual dashboard wire response', () => {
        const snapshot = {
            meals: {
                items: [
                    {
                        id: entityId<'meal'>('meal-1'),
                        mealType: 'Lunch',
                        date: utcInstant(''),
                        totalCalories: 500,
                        totalProteins: 30,
                        totalFats: 10,
                        totalCarbs: 40,
                        items: [
                            { productName: 'Рис', productBaseUnit: 'G', amount: 150 },
                            { recipeName: 'Салат', recipeId: 'recipe-1', amount: 2 },
                        ],
                    },
                ],
            },
        };
        const labels: Record<string, string> = { 'MEAL_TYPES.LUNCH': 'Обед', 'GENERAL.UNITS.G': 'г', 'QUICK_MEAL.SERVINGS_FEW': 'порции' };
        const view = requiredItem(
            buildMealViews(snapshot as never, undefined, key => labels[key] ?? key, 'ru'),
            0,
        );
        expect(view.title).toBe('Обед');
        expect(view.itemSummary).toBe('Рис — 150 г, Салат — 2 порции');
    });
});

describe('client dashboard archived meal projection', () => {
    it('preserves the recorded totals for an unclassified meal whose original product is no longer available', () => {
        const meal: MealResponseDto = {
            id: 'older-meal',
            date: '2026-05-22T12:00:00Z',
            mealType: null,
            totalCalories: 420,
            totalProteins: 25,
            totalFats: 15,
            totalCarbs: 50,
            totalFiber: 7,
            totalAlcohol: 0,
            isNutritionAutoCalculated: true,
            items: [{ id: 'archived-item', mealId: 'older-meal', amount: 2, productId: 'archived-product' }],
        };
        const snapshot = createDashboardSnapshot() as DietologistDashboardSnapshot;
        snapshot.meals = { items: [meal], total: 1 };
        const client = createClient();
        const missing = diaryMeals(client, [meal], 'en', key => key);
        expect(missing[0]?.description).toBe('DIETOLOGIST_NUTRITION.UNKNOWN_ITEM');
        expect(diaryMeals({ ...client, permissions: { ...client.permissions, shareMeals: false } }, [meal], 'en', key => key)).toEqual([]);
        const base = { mealId: meal.id, amount: 1 };
        const mix = {
            ...meal,
            items: [
                { ...base, id: 'p', productName: 'Milk', productBaseUnit: 'ml' },
                { ...base, id: 'r', recipeName: 'Toast' },
            ],
        };
        const projected = diaryMeals(client, [mix], 'en', key => key);
        expect(projected[0]?.description).toBe('Milk, Toast');
        expect(projected[0]?.ingredients[0]?.quantity).toContain('GENERAL.UNITS.ML');
        expect(projected[0]?.ingredients[1]?.quantity).toContain('SERVINGS_ONE');

        expect(buildMealViews(snapshot)).toEqual([
            expect.objectContaining({
                id: meal.id,
                title: 'MEAL_TYPES.OTHER',
                calories: '420 kcal',
                itemSummary: '-',
            }),
        ]);
    });
});

describe('client dashboard detail mapper', () => {
    it('uses the recipe name in a hydrated meal with no product', () => {
        const meal = { sourceType: 'Recipe', recipe: { name: 'Porridge', id: 'porridge' }, amount: 1 };
        const snapshot = createDashboardSnapshot() as DietologistDashboardSnapshot;
        const original = requiredItem(snapshot.meals.items, 0);
        const detail = { ...original, items: [meal] };
        const withRecipe = { ...snapshot, meals: { ...snapshot.meals, items: [detail] } };
        expect(buildMealViews(withRecipe as DietologistDashboardSnapshot)[0]?.itemSummary).toContain('Porridge');
    });
    it('maps shared dashboard details for meals, body, hydration and fasting', () => {
        const snapshot = createDashboardSnapshot();

        expect(buildMealViews(snapshot as never)[0]).toEqual(
            expect.objectContaining({
                title: 'MEAL_TYPES.LUNCH',
                calories: '640 kcal',
                itemSummary: 'Chicken — 150 GENERAL.UNITS.G',
            }),
        );
        expect(buildWeightView(snapshot as never)?.delta).toBe('+1.2 kg');
        expect(buildHydrationView(snapshot as never)).toEqual({ total: '1500 ml', goal: '2000 ml', progress: 75 });
        expect(buildFastingView(snapshot as never)).toEqual(
            expect.objectContaining({
                status: 'FASTING.BADGE_ACTIVE',
                protocol: 'FASTING.PROTOCOL_16_8',
                plannedDuration: '16 h',
            }),
        );
    });

    it('formats client measurements in the dietologist imperial system', () => {
        const snapshot = createDashboardSnapshot();

        expect(buildClientProfileChips(createClient(), 'imperial')).toContain('5 ft 10.9 in');
        expect(buildBodyTiles(snapshot as never, undefined, 'imperial').map(tile => tile.value)).toEqual([
            '161.4 lb',
            '33.1 in',
            '1500 ml',
            '1',
        ]);
        expect(buildWeightView(snapshot as never, 'imperial')).toEqual(expect.objectContaining({ value: '161.4 lb', delta: '+2.6 lb' }));
        expect(buildWaistView(snapshot as never, 'imperial')).toEqual(expect.objectContaining({ value: '33.1 in' }));
    });

    it('maps recommendations with read state keys', () => {
        expect(
            buildRecommendationViews([
                {
                    id: entityId<'recommendation'>('rec-1'),
                    dietologistUserId: entityId<'user'>('diet-1'),
                    dietologistFirstName: null,
                    dietologistLastName: null,
                    text: 'More protein',
                    isRead: true,
                    createdAtUtc: utcInstant('2026-05-23T00:00:00Z'),
                    readAtUtc: utcInstant('2026-05-23T01:00:00Z'),
                },
            ]),
        ).toEqual([
            {
                id: 'rec-1',
                text: 'More protein',
                createdAtUtc: utcInstant('2026-05-23T00:00:00Z'),
                statusKey: 'DIETOLOGIST.CLIENT_DASHBOARD.RECOMMENDATIONS.READ',
            },
        ]);
    });
});

describe('client fasting localization', () => {
    it('localizes shared status and protocol with the current report translator', () => {
        const snapshot = createDashboardSnapshot() as DietologistDashboardSnapshot;
        const session = snapshot.currentFastingSession;
        if (session === null || session === undefined) {
            throw new Error('Fasting fixture must include a session');
        }
        session.protocol = 'Fast24';
        const translations: Record<string, string> = {
            'FASTING.BADGE_ACTIVE': 'В процессе',
            'FASTING.PROTOCOL_24_0': '24 ч',
        };

        expect(buildFastingView(snapshot, undefined, key => translations[key] ?? key)).toEqual(
            expect.objectContaining({ status: 'В процессе', protocol: '24 ч' }),
        );
    });

    it('uses the localized plan type for an unknown or absent protocol', () => {
        const snapshot = createDashboardSnapshot() as DietologistDashboardSnapshot;
        const session = snapshot.currentFastingSession;
        if (session === null || session === undefined) {
            throw new Error('Fasting fixture must include a session');
        }
        session.planType = 'Cyclic';
        session.protocol = 'FutureCyclicProtocol';
        expect(buildFastingView(snapshot)?.protocol).toBe('FASTING.MODE_CYCLIC');
        session.protocol = '';
        expect(buildFastingView(snapshot)?.protocol).toBe('FASTING.MODE_CYCLIC');
    });
});

describe('client dashboard partial measurements', () => {
    it('shows the recorded hydration amount when the client has no daily goal', () => {
        const snapshot = createDashboardSnapshot() as DietologistDashboardSnapshot;
        snapshot.hydration = { dateUtc: calendarDate('2026-05-23'), totalMl: 1500, goalMl: null };

        expect(buildHydrationView(snapshot)).toEqual({ total: '1500 ml', goal: null, progress: null });
    });

    it('preserves a historical fasting check-in with one recorded rating and two unavailable ones', () => {
        const snapshot = createDashboardSnapshot() as DietologistDashboardSnapshot;
        const session = snapshot.currentFastingSession;
        if (session === null || session === undefined) {
            throw new Error('Fasting fixture must include a session');
        }
        session.checkInAtUtc = utcInstant('2026-05-23T10:00:00Z');
        session.energyLevel = 4;

        expect(buildFastingView(snapshot)?.checkInSummary).toBe('- / 4 / -');
    });

    it('shows no trend for rounding noise and a negative delta when the previous reading is genuinely higher', () => {
        const snapshot = createDashboardSnapshot() as DietologistDashboardSnapshot;
        snapshot.weight = {
            ...snapshot.weight,
            latest: { date: calendarDate('2026-05-23'), weightKg: 73.18 },
            previous: { date: calendarDate('2026-05-22'), weightKg: 73.2 },
        };
        expect(buildWeightView(snapshot)?.delta).toBe('0 kg');

        snapshot.weight.previous = { date: calendarDate('2026-05-22'), weightKg: 74.2 };
        expect(buildWeightView(snapshot)?.delta).toBe('-1 kg');
    });
});

function createDashboardSnapshot(): unknown {
    return {
        date: '2026-05-23T00:00:00Z',
        dateTo: '2026-05-23T00:00:00Z',
        dailyGoal: 2000,
        weeklyCalorieGoal: 14000,
        statistics: {
            totalCalories: 1234,
            averageProteins: 82,
            averageFats: 44,
            averageCarbs: 151,
            averageFiber: 21,
        },
        weeklyCalories: [],
        weight: {
            latest: { date: calendarDate('2026-05-23T00:00:00Z'), weightKg: 73.2 },
            previous: { date: calendarDate('2026-05-22T00:00:00Z'), weightKg: 72 },
        },
        waist: { latest: { date: calendarDate('2026-05-23T00:00:00Z'), circumferenceCm: 84 }, previous: null, desiredWaistCm: 80 },
        meals: {
            items: [
                {
                    id: entityId<'meal'>('meal-1'),
                    date: utcInstant('2026-05-23T12:30:00Z'),
                    mealType: 'Lunch',
                    comment: null,
                    totalCalories: 640,
                    totalProteins: 42,
                    totalFats: 22,
                    totalCarbs: 64,
                    items: [{ id: 'item-1', mealId: 'meal-1', amount: 150, sourceType: 'Product', product: { name: 'Chicken' } }],
                },
            ],
            total: 1,
        },
        hydration: { dateUtc: '2026-05-23T00:00:00Z', totalMl: 1500, goalMl: 2000 },
        currentFastingSession: {
            id: entityId<'fasting-session'>('fast-1'),
            startedAtUtc: utcInstant('2026-05-23T00:00:00Z'),
            endedAtUtc: null,
            initialPlannedDurationHours: 16,
            addedDurationHours: 0,
            durationRevision: 0,
            plannedDurationHours: 16,
            protocol: 'Fast16Eat8',
            planType: 'Intermittent',
            occurrenceKind: 'FastingWindow',
            cyclicFastDays: null,
            cyclicEatDays: null,
            cyclicEatDayFastHours: null,
            cyclicEatDayEatingWindowHours: null,
            cyclicPhaseDayNumber: null,
            cyclicPhaseDayTotal: null,
            isCompleted: false,
            status: 'Active',
            notes: null,
            checkInAtUtc: null,
            hungerLevel: null,
            energyLevel: null,
            moodLevel: null,
            symptoms: [],
            checkInNotes: null,
            checkIns: [],
        },
    };
}

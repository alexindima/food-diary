import { describe, expect, it } from 'vitest';

import { nutritionMealFixture, nutritionSnapshotFixture } from '../../../../testing/nutrition-details.fixtures';
import { requiredItem } from '../../../../testing/required-item';
import { createEmptyRecipeSnapshot, mealItemFromStored } from '../../../shared/models/meal.data';
import { entityId } from '../../../shared/models/semantics/entity-id';
import {
    buildDaySummaryProducts,
    hasMatchingNutritionTotal,
    nutritionDayProgress,
    savedMealItemCalories,
} from './nutrition-details.mapper';

describe('Nutrition source attribution', () => {
    registerAiTests();
    registerFallbackTests();
});

describe('Meal product detail in the day summary', () => {
    it('groups saved portions across all metrics only when the breakdown matches the recorded meal', () => {
        const meal = nutritionMealFixture({
            items: [
                {
                    id: 'product-item',
                    mealId: 'meal-1',
                    productId: 'product-1',
                    productName: 'Milk',
                    productBaseAmount: 100,
                    productCaloriesPerBase: 100,
                    productProteinsPerBase: 5,
                    amount: 50,
                },
                {
                    id: 'recipe-item',
                    mealId: 'meal-1',
                    recipeId: 'recipe-1',
                    recipeName: 'Soup',
                    recipeServings: 4,
                    recipeTotalCalories: 400,
                    recipeTotalProteins: 20,
                    recipeTotalFats: 0,
                    recipeTotalCarbs: 0,
                    recipeTotalFiber: 0,
                    amount: 1.5,
                },
            ],
        });
        const milkCalories = 50;
        const soupCalories = 150;
        expect(buildDaySummaryProducts(meal, 'en')).toEqual([
            { name: 'Milk', calories: milkCalories, protein: 2.5, carbs: 0, fats: 0, fiber: 0 },
            { name: 'Soup', calories: soupCalories, protein: 7.5, carbs: 0, fats: 0, fiber: 0 },
        ]);
        expect(savedMealItemCalories(meal, 'en')).toEqual([milkCalories, soupCalories]);
        expect(savedMealItemCalories({ ...meal, totalCalories: 400 }, 'en')).toBeNull();
        expect(buildDaySummaryProducts({ ...meal, totalCalories: 400 }, 'en')).toEqual([]);
        expect(buildDaySummaryProducts({ ...meal, isNutritionAutoCalculated: false }, 'en')).toEqual([]);
    });
});

function registerAiTests(): void {
    it.each([
        ['ru', 'Курица', 'Курица'],
        ['ru', null, 'Chicken'],
        ['en', 'Курица', 'Chicken'],
    ] as const)('uses the recorded AI totals and the selected language %s with translation %s', (language, nameLocal, expectedName) => {
        const meal = nutritionMealFixture({
            totalCalories: 100,
            totalProteins: 7,
            aiSessions: [
                {
                    id: 'session',
                    mealId: 'meal-1',
                    recognizedAtUtc: '2026-10-28T09:00:00Z',
                    items: [
                        {
                            id: 'accepted',
                            sessionId: 'session',
                            nameEn: 'Chicken',
                            nameLocal,
                            amount: 90,
                            unit: 'g',
                            calories: 100,
                            proteins: 7,
                            fats: 0,
                            carbs: 0,
                            fiber: 0,
                            alcohol: 0,
                            resolution: 'Accepted',
                        },
                        {
                            id: 'rejected',
                            sessionId: 'session',
                            nameEn: 'Rejected',
                            amount: 50,
                            unit: 'g',
                            calories: 100,
                            proteins: 20,
                            fats: 0,
                            carbs: 0,
                            fiber: 0,
                            alcohol: 0,
                            resolution: 'Rejected',
                        },
                    ],
                },
            ],
        });
        expect(savedMealItemCalories(meal, language)).toEqual([meal.totalCalories]);
        expect(buildDaySummaryProducts(meal, language)).toEqual([
            { name: expectedName, calories: 100, protein: 7, fats: 0, carbs: 0, fiber: 0 },
        ]);
    });
}

describe('Daily nutrition metric totals', () => {
    it.each([
        ['calories', { current: 875, goal: 2000 }],
        ['protein', { current: 35, goal: null }],
        ['fats', { current: 25, goal: 60 }],
        ['carbs', { current: 85, goal: null }],
    ] as const)('uses recorded daily progress for %s', (metric, expectedProgress) => {
        const snapshot = nutritionSnapshotFixture([], {
            statistics: { totalCalories: 875, averageProteins: 35, averageFats: 25, averageCarbs: 85, averageFiber: 5, fatGoal: 60 },
        });

        expect(nutritionDayProgress(snapshot, metric)).toEqual(expectedProgress);
    });

    it('shows recorded fat progress when a legacy daily snapshot has no fat goal', () => {
        const recordedFat = 25;
        const snapshot = nutritionSnapshotFixture([], {
            statistics: { totalCalories: 875, averageProteins: 35, averageFats: recordedFat, averageCarbs: 85, averageFiber: 5 },
        });

        expect(nutritionDayProgress(snapshot, 'fats')).toEqual({ current: recordedFat, goal: null });
    });

    it('keeps manual calorie totals separate even if a recorded product is present', () => {
        const meal = nutritionMealFixture({
            totalCalories: 340,
            isNutritionAutoCalculated: false,
            manualCalories: 340,
            items: [{ id: 'item', mealId: 'meal-1', productId: 'product', productName: 'Milk', productCaloriesPerBase: 50, amount: 100 }],
        });

        expect(buildDaySummaryProducts(meal, 'en')).toEqual([]);
        expect(savedMealItemCalories(meal, 'en')).toBeNull();
    });

    it('skips item totals when a historical product has no usable base amount', () => {
        const meal = nutritionMealFixture({
            totalFats: 8,
            items: [
                {
                    id: 'item',
                    mealId: 'meal-1',
                    productId: 'product',
                    productName: 'Milk',
                    productFatsPerBase: 4,
                    productBaseAmount: 0,
                    amount: 100,
                },
            ],
        });

        expect(buildDaySummaryProducts(meal, 'en')).toEqual([]);
        expect(savedMealItemCalories(meal, 'en')).toBeNull();
    });
});

describe('Daily nutrition consistency', () => {
    it('accepts the rounded dashboard total for a more precise recorded meal', () => {
        const meals = [nutritionMealFixture({ totalProteins: 0.105 })];
        const dashboardTotal = 0.1;
        const outdatedTotal = 0.09;

        expect(hasMatchingNutritionTotal(meals, 'protein', dashboardTotal)).toBe(true);
        expect(hasMatchingNutritionTotal(meals, 'protein', outdatedTotal)).toBe(false);
    });
});

function registerFallbackTests(): void {
    it('does not invent a product breakdown when the snapshot is incomplete or disagrees with the recorded total', () => {
        const meal = nutritionMealFixture({
            totalProteins: 12,
            items: [
                {
                    id: 'item',
                    mealId: 'meal-1',
                    productId: 'product',
                    productName: 'Milk',
                    productBaseAmount: 100,
                    productCaloriesPerBase: 400,
                    productProteinsPerBase: 20,
                    amount: 50,
                },
            ],
        });
        expect(buildDaySummaryProducts(meal, 'en')).toEqual([]);
        expect(savedMealItemCalories(meal, 'en')).toEqual([meal.totalCalories]);
        const missing = { ...meal, items: [{ ...requiredItem(meal.items, 0), product: null, recipe: null }] };
        expect(buildDaySummaryProducts(missing, 'en')).toEqual([]);
        expect(savedMealItemCalories(missing, 'en')).toBeNull();
    });

    it('keeps missing goals absent and supports an empty recorded day', () => {
        expect(nutritionDayProgress(nutritionSnapshotFixture(), 'fiber')).toEqual({ current: 0, goal: null });
        expect(buildDaySummaryProducts(nutritionMealFixture({ totalCalories: 0, totalProteins: 0 }), 'en')).toEqual([]);
    });

    it('attributes the saved rounded total to a product when an older meal has no AI sessions', () => {
        const savedFatTotal = 4.13;
        const servedAmount = 33;
        const fatsPerBase = 12.5;
        const meal = {
            ...nutritionMealFixture({
                totalCalories: 0,
                totalProteins: 0,
                totalFats: savedFatTotal,
                items: [
                    {
                        id: 'historical-product',
                        mealId: 'meal-1',
                        productId: 'saved-product',
                        productName: 'Hard cheese',
                        productBaseAmount: 100,
                        productFatsPerBase: fatsPerBase,
                        amount: servedAmount,
                    },
                ],
            }),
            aiSessions: undefined,
        };

        expect(buildDaySummaryProducts(meal, 'en')).toMatchObject([{ name: 'Hard cheese', fats: 4.125 }]);
    });
}

describe('Historical recipe nutrition attribution', () => {
    const savedProtein = 10;
    const meal = nutritionMealFixture({
        totalProteins: savedProtein,
        items: [
            {
                id: 'product-item',
                mealId: 'meal-1',
                productId: 'milk',
                productName: 'Milk',
                productBaseAmount: 100,
                productCaloriesPerBase: 200,
                productProteinsPerBase: savedProtein,
                amount: 100,
            },
        ],
    });

    it.each([null, undefined, 0])('distinguishes absent recipe protein from a recorded zero (%s)', total => {
        const recipe = {
            ...createEmptyRecipeSnapshot(),
            id: entityId<'recipe'>('recipe-1'),
            name: 'Lemon water',
            servings: 2,
            totalCalories: 0,
            totalProteins: total,
            totalFats: 0,
            totalCarbs: 0,
            totalFiber: 0,
        };
        const recipeItem = mealItemFromStored({ id: entityId<'meal-item'>('recipe-item'), mealId: meal.id }, 1, { product: null, recipe });

        const products = buildDaySummaryProducts({ ...meal, items: [...meal.items, recipeItem] }, 'en');
        expect(products).toMatchObject(
            total === 0
                ? [
                      { name: 'Milk', protein: savedProtein },
                      { name: 'Lemon water', protein: 0 },
                  ]
                : [],
        );
    });
});

it('does not display a blank product label even if the item fully accounts for the calories', () => {
    const meal = nutritionMealFixture({
        items: [
            {
                id: 'item',
                mealId: 'meal-1',
                productId: 'product',
                productName: '  ',
                productBaseAmount: 1,
                amount: 1,
                productCaloriesPerBase: 200,
                productProteinsPerBase: 10,
            },
        ],
    });
    expect(buildDaySummaryProducts(meal, 'en')).toEqual([]);
});

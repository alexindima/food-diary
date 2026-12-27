import { describe, expect, it } from 'vitest';

import { nutritionMealFixture } from '../../../../testing/nutrition-details.fixtures';
import { buildMealTimelineItems } from './meal-timeline-items';

const milk = {
    id: 'milk',
    mealId: 'meal-1',
    productId: 'product',
    productName: 'Milk',
    productBaseAmount: 100,
    productBaseUnit: 'ML',
    productCaloriesPerBase: 64,
    amount: 125,
};
const soup = {
    id: 'soup',
    mealId: 'meal-1',
    recipeId: 'recipe',
    recipeName: 'Soup',
    recipeServings: 4,
    recipeTotalCalories: 320,
    amount: 1.5,
};
const apple = {
    id: 'apple',
    sessionId: 'recognition',
    nameLocal: 'Яблоко',
    nameEn: 'Apple',
    amount: 1,
    unit: 'piece',
    calories: 90,
    proteins: 0,
    fats: 0,
    carbs: 0,
    fiber: 0,
    alcohol: 0,
};

describe('Meal timeline contents', () => {
    it('uses the saved product unit, fractional recipe servings and portion calories', () => {
        const meal = nutritionMealFixture({ items: [milk, soup] });
        expect(buildMealTimelineItems(meal, 'ru-RU')).toEqual([
            { name: 'Milk', amount: 125, unitKey: 'GENERAL.UNITS.ML', unitText: null, calories: 80 },
            { name: 'Soup', amount: 1.5, unitKey: 'MEAL_DETAIL.SERVINGS_OTHER', unitText: null, calories: 120 },
        ]);
    });

    it('localizes whole servings for the current language', () => {
        const meal = nutritionMealFixture({ items: [{ ...soup, amount: 2 }], totalCalories: 160 });
        expect(buildMealTimelineItems(meal, 'ru_RU')).toMatchObject([{ unitKey: 'MEAL_DETAIL.SERVINGS_FEW' }]);
        expect(buildMealTimelineItems(meal, 'en-US')).toMatchObject([{ unitKey: 'MEAL_DETAIL.SERVINGS_OTHER' }]);
    });

    it('keeps included AI amounts and calories aligned after saved products, skipping rejected items', () => {
        const meal = nutritionMealFixture({
            items: [milk],
            aiSessions: [
                {
                    id: 'recognition',
                    mealId: 'meal-1',
                    recognizedAtUtc: '2026-10-28T09:00:00Z',
                    items: [
                        { ...apple, id: 'ignored', resolution: 'Rejected' },
                        { ...apple, resolution: 'Accepted' },
                        { ...apple, id: 'legacy', nameEn: 'Jam', nameLocal: ' ', unit: 'tsp', calories: 30 },
                    ],
                },
            ],
        });

        expect(buildMealTimelineItems(meal, 'ru')).toEqual([
            { name: 'Milk', amount: 125, unitKey: 'GENERAL.UNITS.ML', unitText: null, calories: 80 },
            { name: 'Яблоко', amount: 1, unitKey: 'GENERAL.UNITS.PCS', unitText: null, calories: 90 },
            { name: 'Jam', amount: 1, unitKey: null, unitText: 'tsp', calories: 30 },
        ]);
        expect(buildMealTimelineItems(meal, 'en').map(item => item.name)).toEqual(['Milk', 'Apple', 'Jam']);
    });

    it.each([
        { isNutritionAutoCalculated: false },
        { totalCalories: 201 },
        { unknownNutrients: ['caloriesPerBase'] },
        { items: [milk, { ...soup, unknownNutrients: ['caloriesPerBase'] }] },
    ])('keeps portions without distributing manual, mismatched or unknown calories (%#)', overrides => {
        const meal = nutritionMealFixture({ items: [milk, soup], ...overrides });
        expect(buildMealTimelineItems(meal, 'en')).toMatchObject([
            { name: 'Milk', amount: 125, calories: null },
            { name: 'Soup', amount: 1.5, calories: null },
        ]);
    });

    it('preserves unavailable rows without inventing a name, unit or partial breakdown', () => {
        const meal = nutritionMealFixture({ items: [milk, { id: 'missing', mealId: 'meal-1', amount: 2 }] });
        expect(buildMealTimelineItems(meal, 'en')).toMatchObject([
            { name: 'Milk', calories: null },
            { name: '', amount: 2, unitKey: null, unitText: null, calories: null },
        ]);
        expect(buildMealTimelineItems(nutritionMealFixture(), 'en')).toEqual([]);
    });
});

it('uses the English name and omits attribution for a manual total with unlocalized AI items', () => {
    const meal = nutritionMealFixture({
        isNutritionAutoCalculated: false,
        aiSessions: [
            { id: 'recognition', mealId: 'meal-1', recognizedAtUtc: '2026-10-28T09:00:00Z', items: [{ ...apple, nameLocal: null }] },
        ],
    });
    expect(buildMealTimelineItems(meal, 'ru')).toMatchObject([{ name: 'Apple', calories: null }]);
});

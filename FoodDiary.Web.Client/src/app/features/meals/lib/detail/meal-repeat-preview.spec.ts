import { describe, expect, it } from 'vitest';

import {
    createEmptyProductSnapshot,
    createEmptyRecipeSnapshot,
    type Meal,
    type MealAiItem,
    mealItemFromStored,
} from '../../../../shared/models/meal.data';
import { MeasurementUnit } from '../../../../shared/models/product.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId, type MealItemId } from '../../../../shared/models/semantics/entity-id';
import { buildRepeatRows, calculateRepeatNutrition } from './meal-repeat-preview';

const mealId = entityId<'meal'>('meal');
const identity = (id: string): { id: MealItemId; mealId: Meal['id'] } => ({ id: entityId<'meal-item'>(id), mealId });
const half = 0.5;
const portion = 150;
const sip = 10;
const translate = (key: string): string => `translated:${key}`;
const emptyMeal: Meal = {
    id: mealId,
    date: utcInstant('2026-09-05T09:00:00Z'),
    totalCalories: 0,
    totalProteins: 0,
    totalFats: 0,
    totalCarbs: 0,
    totalFiber: 0,
    totalAlcohol: 0,
    isNutritionAutoCalculated: true,
    items: [],
};
const product = {
    ...createEmptyProductSnapshot(),
    id: entityId<'product'>('product'),
    name: 'Яблоко',
    baseAmount: 100,
    caloriesPerBase: 50,
    carbsPerBase: 12,
};
const recipe = {
    ...createEmptyRecipeSnapshot(),
    name: 'Суп',
    snapshotTotalGrams: 900,
    cookedWeightGrams: 1200,
    servings: 3,
    totalCalories: 600,
    totalProteins: 30,
    totalFats: 18,
    totalCarbs: 60,
    totalFiber: 9,
    totalAlcohol: 0,
};
const aiFood: MealAiItem = {
    id: 'ai',
    sessionId: 'session',
    nameEn: 'Coffee',
    nameLocal: ' Кофе ',
    amount: 200,
    unit: 'мл',
    resolution: 'Accepted',
    calories: 40,
    proteins: 2,
    fats: 1,
    carbs: 5,
    fiber: 0,
    alcohol: 0,
};
const mixed: Meal = {
    ...emptyMeal,
    items: [
        mealItemFromStored(identity('fruit'), portion, { product, recipe: null }),
        mealItemFromStored(identity('soup'), 2, { product: null, recipe }),
    ],
    aiSessions: [
        { id: 'session', mealId, recognizedAtUtc: emptyMeal.date, items: [aiFood, { ...aiFood, id: 'rejected', resolution: 'Rejected' }] },
    ],
};

describe('buildRepeatRows', () => {
    it('uses saved amounts and weights, preserves source ids and filters discarded AI detections', () => {
        const rows = buildRepeatRows(mixed, translate, 'ru');
        expect(rows).toMatchObject([
            { id: 'fruit', amount: 150, name: 'Яблоко', unit: translate('GENERAL.UNITS.G'), gramsPerUnit: 1, nutrition: { calories: 75 } },
            {
                id: 'soup',
                amount: 2,
                name: 'Суп',
                unit: translate('QUICK_MEAL.SERVINGS_FEW'),
                gramsPerUnit: 300,
                isRecipe: true,
                nutrition: { calories: 400 },
            },
            { id: 'ai', amount: 200, name: 'Кофе', unit: translate('GENERAL.UNITS.ML'), gramsPerUnit: null, nutrition: { calories: 40 } },
        ]);
    });

    it('keeps legacy AI items, falls back to English for a blank local name and preserves custom units', () => {
        const items = [
            { ...aiFood, nameLocal: ' ', resolution: null, unit: 'grams' },
            { ...aiFood, id: 'cup', unit: 'cup' },
        ];
        const meal = { ...emptyMeal, aiSessions: [{ id: 'session', mealId, recognizedAtUtc: emptyMeal.date, items }] };
        expect(buildRepeatRows(meal, translate, 'en')).toMatchObject([
            { name: 'Coffee', unit: translate('GENERAL.UNITS.G'), gramsPerUnit: 1 },
            { unit: 'cup', gramsPerUnit: null },
        ]);
    });

    it('never invents grams from a later recipe yield, pieces or ml, even with two legacy sources', () => {
        const items = [
            mealItemFromStored(identity('old'), 1, { product: null, recipe: { ...recipe, snapshotTotalGrams: null } }),
            mealItemFromStored(identity('pieces'), 2, { product: { ...product, baseUnit: MeasurementUnit.PCS }, recipe }),
            mealItemFromStored(identity('ml'), portion, { product: { ...product, baseUnit: MeasurementUnit.ML }, recipe: null }),
        ];
        expect(buildRepeatRows({ ...emptyMeal, items }, translate, 'en')).toMatchObject([
            { unit: translate('QUICK_MEAL.SERVINGS_ONE'), gramsPerUnit: null },
            { unit: translate('GENERAL.UNITS.PCS'), gramsPerUnit: null, name: product.name, nutrition: { calories: 1 } },
            { unit: translate('GENERAL.UNITS.ML'), gramsPerUnit: null },
        ]);
    });
});

describe('calculateRepeatNutrition', () => {
    it('scales all rows once, including the whole AI item, but treats a partial selection as absolute quantities', () => {
        const rows = buildRepeatRows(mixed, translate, 'ru');
        expect(calculateRepeatNutrition(mixed, rows, null, half)).toEqual({
            calories: 257.5,
            proteins: 11,
            fats: 6.5,
            carbs: 31.5,
            fiber: 3,
            alcohol: 0,
        });
        const amounts = new Map([
            ['soup', half],
            ['ai', aiFood.amount * half],
        ]);
        expect(calculateRepeatNutrition(mixed, rows, amounts, 2)).toEqual({
            calories: 120,
            proteins: 6,
            fats: 3.5,
            carbs: 12.5,
            fiber: 1.5,
            alcohol: 0,
        });
        expect(calculateRepeatNutrition(mixed, rows, new Map(), 1).calories).toBe(0);
    });

    it('distinguishes two rows of the same product, adds before rounding and rounds midpoints to even', () => {
        const item = { product: { ...product, caloriesPerBase: 1, carbsPerBase: 12.5 }, recipe: null };
        const items = [mealItemFromStored(identity('a'), half, item), mealItemFromStored(identity('b'), half, item)];
        const meal = { ...emptyMeal, items };
        const rows = buildRepeatRows(meal, translate, 'en');
        expect(calculateRepeatNutrition(meal, rows, null, 1)).toMatchObject({ calories: 0.01, carbs: 0.12 });
        expect(calculateRepeatNutrition(meal, rows, new Map([['b', 2]]), 1)).toMatchObject({ calories: 0.02 });
    });

    it('propagates only missing fields from selected foods and clears them when those foods are excluded', () => {
        const items = [
            mealItemFromStored(identity('food'), product.baseAmount, {
                product: { ...product, unknownNutrients: ['fiberPerBase'] },
                recipe: null,
            }),
            mealItemFromStored(identity('recipe'), 1, { product: null, recipe: { ...recipe, unknownNutrients: ['carbsPerBase'] } }),
        ];
        const meal = { ...emptyMeal, unknownNutrients: ['carbsPerBase', 'fiberPerBase'], items };
        const rows = buildRepeatRows(meal, translate, 'ru');
        expect(calculateRepeatNutrition(meal, rows, null, 1)).toMatchObject({ calories: 250, fiber: null, carbs: null });
        expect(calculateRepeatNutrition(meal, rows, new Map([['food', product.baseAmount * half]]), 1)).toMatchObject({
            calories: 25,
            fiber: null,
            carbs: 6,
        });
        expect(calculateRepeatNutrition(meal, rows, new Map([['recipe', 1]]), 1)).toMatchObject({ calories: 200, fiber: 3, carbs: null });
    });

    it('does not turn a missing snapshot into a zero-calorie food', () => {
        const missing = mealItemFromStored(identity('lost'), 1, { product: null, recipe: null });
        const meal = { ...mixed, items: [missing] };
        const rows = buildRepeatRows(meal, translate, 'ru');
        expect(rows[0]).toMatchObject({ name: translate('MEAL_DETAIL.SUMMARY.UNKNOWN_ITEM'), unit: '', nutrition: { calories: null } });
        expect(calculateRepeatNutrition(meal, rows, null, 1).calories).toBeNull();
        expect(calculateRepeatNutrition(meal, rows, new Map([['ai', aiFood.amount]]), 1).calories).toBe(aiFood.calories);
    });

    it('uses proportional manual nutrition regardless of ingredients and preserves unavailable legacy totals', () => {
        const meal = {
            ...mixed,
            isNutritionAutoCalculated: false,
            manualCalories: 245.25,
            totalProteins: 32,
            unknownNutrients: ['fiberPerBase'],
        };
        const rows = buildRepeatRows(meal, translate, 'ru');
        expect(calculateRepeatNutrition(meal, rows, null, half)).toMatchObject({ calories: 122.62, proteins: 16, fiber: null });
        expect(calculateRepeatNutrition(meal, rows, new Map([['ai', sip]]), 2)).toMatchObject({
            calories: 490.5,
            proteins: 64,
            fiber: null,
        });
    });
});

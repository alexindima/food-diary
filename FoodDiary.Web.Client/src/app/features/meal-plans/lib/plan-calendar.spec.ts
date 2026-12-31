import { describe, expect, it } from 'vitest';

import { MeasurementUnit } from '../../../shared/models/product.data';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { MealPlan, MealPlanMeal } from '../models/meal-plan.data';
import { planDayNumber, planDurationDays, plannedMealTypeFromStored, plannedServings } from '../models/meal-plan-values';
import { currentNumber, dateSpan, DAYS_IN_WEEK, imageFor, type MenuDay, menuDays, servingLabel, shiftDay, totalOf } from './plan-calendar';

const firstDay = '2028-02-28';
const leapDay = '2028-02-29';
const meal: MealPlanMeal = {
    id: entityId<'meal-plan-meal'>('planned-a'),
    recipeId: entityId<'recipe'>('recipe'),
    mealType: plannedMealTypeFromStored('Lunch'),
    servings: plannedServings(2),
    calories: 500,
    proteins: 24,
    fats: 0,
    carbs: null,
};
const plan: MealPlan = {
    id: entityId<'meal-plan'>('copy'),
    name: 'Plan',
    dietType: 'Balanced',
    isCurated: false,
    isActive: true,
    startDate: firstDay,
    durationDays: planDurationDays(DAYS_IN_WEEK),
    days: [
        {
            id: entityId<'meal-plan-day'>('day'),
            dayNumber: planDayNumber(2),
            meals: [meal, { ...meal, id: entityId<'meal-plan-meal'>('planned-b') }],
        },
    ],
};

describe('Products in a personal week', () => {
    it('normalizes absent products for both missing and recipe-only days', () => {
        const days = menuDays(plan, firstDay, 'en', []);
        expect(days[0]).toMatchObject({ meals: [], products: [] });
        expect(days[1]?.meals).toHaveLength(2);
        expect(days[1]?.products).toEqual([]);
    });

    const productEntry = {
        planProductId: entityId<'meal-plan-product'>('planned-milk'),
        productId: entityId<'product'>('milk'),
        mealId: entityId<'meal'>('diary-milk'),
        canRemoveFromPlan: true,
        date: calendarDate('2028-02-29'),
        amount: 125.5,
        unit: MeasurementUnit.ML,
        revision: 'logged',
        baseAmount: 100,
        caloriesPerBase: 55,
        proteinsPerBase: null,
        fatsPerBase: 0,
        carbsPerBase: null,
    };
    const milk = {
        id: productEntry.planProductId,
        name: 'Milk',
        unit: productEntry.unit,
        mealType: meal.mealType,
        productId: productEntry.productId,
        amount: 200,
        calories: 110,
    };
    const snack = { id: entityId<'meal-plan-day'>('snack'), dayNumber: planDayNumber(2), meals: [], products: [milk] };
    it('matches the product, date and plan row separately for repeat uses', () => {
        const dinner = { ...milk, id: entityId<'meal-plan-product'>('dinner-milk') };
        const repeated = { ...plan, days: [{ ...snack, products: [milk, dinner] }] };
        const days = menuDays(repeated, leapDay, 'ru', [
            productEntry,
            { ...productEntry, planProductId: dinner.id, date: calendarDate(firstDay) },
            { ...productEntry, planProductId: dinner.id, productId: entityId<'product'>('other') },
        ]);
        expect(days[1]).toMatchObject({
            count: 1,
            fullyLogged: false,
            products: [{ entry: productEntry, amount: milk.amount }, { entry: null }],
        });
        expect(menuDays({ ...repeated, isActive: false }, leapDay, 'ru', [productEntry])[1]?.count).toBe(0);
    });
    it('counts products without changing planned nutrition or marking incomplete days as done', () => {
        const day = (overrides: Partial<MealPlan['days'][number]>): MenuDay | undefined =>
            menuDays({ ...plan, days: [{ ...snack, ...overrides }] }, leapDay, 'ru', [productEntry])[1];
        expect(day({})).toMatchObject({ count: 1, fullyLogged: true, calories: milk.calories });
        expect(day({ meals: [meal] })).toMatchObject({ count: 1, fullyLogged: false });
        expect(day({ hasUnavailableMeals: true })).toMatchObject({ count: 1, fullyLogged: false, calories: null });
    });

    it('keeps product-only days visible and includes products in mixed meals without inventing unknown nutrition', () => {
        const product = {
            id: entityId<'meal-plan-product'>('planned-product'),
            name: 'Milk',
            productId: entityId<'product'>('milk'),
            amount: 150,
            unit: MeasurementUnit.ML,
            mealType: meal.mealType,
            calories: 90,
            proteins: 4.5,
            fats: null,
        };
        const day = { id: entityId<'meal-plan-day'>('mixed'), dayNumber: planDayNumber(1), meals: [meal], products: [product] };
        const days = menuDays({ ...plan, days: [day, { ...day, dayNumber: planDayNumber(2), meals: [] }] }, firstDay, 'ru', []);
        const mixedCalories = 590;
        const mixedProtein = 28.5;
        expect(days[0]?.calories).toBe(mixedCalories);
        expect(days[1]?.calories).toBe(product.calories);
        expect(days[1]?.products[0]).toMatchObject({ name: 'Milk', unitKey: 'GENERAL.UNITS.ML', amount: 150 });
        expect(totalOf([meal, product], 'proteins')).toBe(mixedProtein);
        expect(totalOf([meal, product], 'fats')).toBeNull();
        expect(days[2]?.calories).toBeNull();
    });
});

describe('Meal plan calendar', () => {
    it('avoids five-digit calendar years and keeps fractional servings localized', () => {
        expect(shiftDay('9999-12-31', 1)).toBe('');
        expect(imageFor({ ...meal, recipeImageUrl: ' https://example.org/lunch.png ' })).toBe('https://example.org/lunch.png');
        const servings = 1.5;
        expect(servingLabel(servings, 'ru-RU')).toBe('MEAL_PLANS.UI.SERVINGS_FEW');
        expect(servingLabel(2, 'en')).toBe('MEAL_PLANS.UI.SERVINGS_MANY');
    });
});

describe('Meal plan diary calendar', () => {
    it('maps the correct occurrence by date and plan row without filling missing days or modifying planned amounts', () => {
        const entry = {
            mealId: entityId<'meal'>('diary'),
            canRemoveFromPlan: true,
            planMealId: meal.id,
            recipeId: meal.recipeId,
            date: calendarDate(leapDay),
            servings: 1,
            revision: 'v1',
            caloriesPerServing: 200,
            proteinsPerServing: 0,
            fatsPerServing: null,
            carbsPerServing: 15,
        };
        const days = menuDays(plan, leapDay, 'ru', [entry]);
        expect(days).toHaveLength(plan.durationDays);
        expect(days[0]).toMatchObject({ date: firstDay, count: 0, calories: null, meals: [] });
        expect(days[1]).toMatchObject({
            date: leapDay,
            today: true,
            count: 1,
            calories: 1000,
            meals: [
                { entry, servings: 2, comparison: { servings: 1, calories: 200 } },
                { entry: null, comparison: null },
            ],
        });
        expect(days[2]?.date).toBe('2028-03-01');
        expect(menuDays({ ...plan, startDate: leapDay }, leapDay, 'ru', [entry])[1]?.count).toBe(0);
        expect(menuDays({ ...plan, isActive: false }, leapDay, 'en', [entry])[1]).toMatchObject({ date: '', count: 0, today: false });
    });
    it.each([
        { servings: 2, caloriesPerServing: 250, comparison: null },
        { servings: 2, caloriesPerServing: 200, comparison: { servings: 2, calories: 400 } },
        { servings: 1.5, caloriesPerServing: null, comparison: { servings: 1.5, calories: null } },
        { servings: 0.5, caloriesPerServing: 0, comparison: { servings: 0.5, calories: 0 } },
    ])(
        'compares the original diary serving with the plan for $servings × $caloriesPerServing kcal',
        ({ servings, caloriesPerServing, comparison }) => {
            const days = menuDays(plan, leapDay, 'en', [
                {
                    mealId: entityId<'meal'>('diary'),
                    canRemoveFromPlan: true,
                    planMealId: meal.id,
                    recipeId: meal.recipeId,
                    date: calendarDate(leapDay),
                    servings,
                    revision: 'v1',
                    caloriesPerServing,
                    proteinsPerServing: null,
                    fatsPerServing: null,
                    carbsPerServing: null,
                },
            ]);
            expect(days[1]?.meals[0]?.comparison).toEqual(comparison);
        },
    );
    it('clamps the initial selection to the plan and uses calendar days across DST and year boundaries', () => {
        expect(currentNumber(plan, '2028-02-26')).toBe(1);
        expect(currentNumber(plan, leapDay)).toBe(2);
        expect(currentNumber(plan, '2028-04-01')).toBe(plan.durationDays);
        expect(shiftDay('2028-03-26', 1)).toBe('2028-03-27');
        expect(dateSpan('2028-12-31', 2, 'en')).toMatch(/2028.*2029/);
        expect(dateSpan('2028-12-31', 2, 'ru', true)).not.toMatch(/2028|2029/);
        expect(dateSpan('2028-02-30', 2, 'ru')).toBe('');
    });
    it('does not mistake incomplete nutrition for zero or multiply pre-scaled totals twice', () => {
        expect(totalOf([meal], 'fats')).toBe(0);
        expect(totalOf([meal], 'calories')).toBe(meal.calories);
        expect(totalOf([{ ...meal, carbs: 10 }, meal], 'carbs')).toBeNull();
        expect(totalOf([], 'proteins')).toBeNull();
    });
});

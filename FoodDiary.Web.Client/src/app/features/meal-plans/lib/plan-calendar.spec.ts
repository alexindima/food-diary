import { describe, expect, it } from 'vitest';

import { calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { MealPlan, MealPlanMeal } from '../models/meal-plan.data';
import { planDayNumber, planDurationDays, plannedMealTypeFromStored, plannedServings } from '../models/meal-plan-values';
import { currentNumber, dateSpan, DAYS_IN_WEEK, imageFor, menuDays, servingLabel, shiftDay, totalOf } from './plan-calendar';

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

describe('Meal plan calendar', () => {
    it('avoids five-digit calendar years and keeps fractional servings localized', () => {
        expect(shiftDay('9999-12-31', 1)).toBe('');
        expect(imageFor({ ...meal, recipeImageUrl: ' https://example.org/lunch.png ' })).toBe('https://example.org/lunch.png');
        const servings = 1.5;
        expect(servingLabel(servings, 'ru-RU')).toBe('MEAL_PLANS.UI.SERVINGS_FEW');
        expect(servingLabel(2, 'en')).toBe('MEAL_PLANS.UI.SERVINGS_MANY');
    });

    it('maps the correct occurrence by date and plan row without filling missing days or modifying planned amounts', () => {
        const entry = {
            mealId: entityId<'meal'>('diary'),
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

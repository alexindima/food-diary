import { roundNutrient, roundToEven } from '../../../shared/lib/nutrition-form.utils';
import { requiredAt } from '../../../shared/lib/required-at';
import { DAYS_OF_WEEK, type GoalsResponse } from '../../../shared/models/goals.data';
import type { Recipe } from '../../../shared/models/recipe.data';
import type { RecipeId } from '../../../shared/models/semantics/entity-id';
import type { MealPlan, MealPlanDay } from '../models/meal-plan.data';
import { DAYS_IN_WEEK, shiftDay, totalOf } from './plan-calendar';

const TENTHS = 10;
type Nutrition = Record<'calories' | 'proteins' | 'fats' | 'carbs', number | null>;
export type RecipePlanDay = {
    number: number;
    date: string;
    selected: boolean;
    occupied: { name: string; calories: number | null; blocked: boolean; sameRecipe: boolean } | null;
    replace: boolean;
    before: number | null;
    total: number | null;
    goal: number | null;
};

export type PlanDaySelection = {
    plan: MealPlan | null;
    goals: GoalsResponse | null;
    recipeId: RecipeId;
    mealType: string;
    calories: number | null;
    selected: readonly number[];
    replacements: readonly number[];
};

export function plannedNutrition(recipe: Recipe | null, count: number): Nutrition {
    function scale(total: number | null | undefined, manual: number | null | undefined): number | null {
        if (recipe === null || recipe.servings < 1) {
            return null;
        }
        const amount = recipe.isNutritionAutoCalculated ? total : (manual ?? total);
        return typeof amount === 'number' ? roundToEven(amount * (count / recipe.servings) * TENTHS) / TENTHS : null;
    }
    return {
        calories: scale(recipe?.totalCalories, recipe?.manualCalories),
        proteins: scale(recipe?.totalProteins, recipe?.manualProteins),
        fats: scale(recipe?.totalFats, recipe?.manualFats),
        carbs: scale(recipe?.totalCarbs, recipe?.manualCarbs),
    };
}

function calorieGoal(goals: GoalsResponse | null, date: string, plan: MealPlan | null): number | null {
    if (date.length > 0 && goals?.calorieCyclingEnabled === true) {
        const offset = (new Date(date).getUTCDay() + DAYS_IN_WEEK - 1) % DAYS_IN_WEEK;
        const day = requiredAt(DAYS_OF_WEEK, offset);
        const target = goals[day.key];
        if (typeof target === 'number' && target > 0) {
            return target;
        }
    }
    return baseGoal(date, goals?.dailyCalorieTarget, plan?.targetCaloriesPerDay);
}

function baseGoal(date: string, daily?: number | null, plan?: number | null): number | null {
    const priorities = date.length > 0 ? [daily, plan] : [plan, daily];
    return priorities.find(n => typeof n === 'number' && n > 0) ?? null;
}

function selectedSlot(day: MealPlanDay | undefined, selection: PlanDaySelection): RecipePlanDay['occupied'] {
    const meals = day?.meals.filter(meal => meal.mealType === selection.mealType) ?? [];
    const first = meals[0];
    if (day?.hasUnavailableMeals === true || meals.length > 1) {
        return { name: '', calories: null, blocked: true, sameRecipe: false };
    }
    if (first === undefined) {
        return null;
    }
    return {
        name: first.recipeName ?? '',
        calories: first.calories ?? null,
        blocked: false,
        sameRecipe: first.recipeId === selection.recipeId,
    };
}

function caloriesBefore(day: MealPlanDay | undefined, replace: boolean, mealType: string): number | null {
    if (day?.hasUnavailableMeals === true) {
        return null;
    }
    const retained = [...(day?.meals.filter(meal => !replace || meal.mealType !== mealType) ?? []), ...(day?.products ?? [])];
    return retained.length > 0 ? totalOf(retained, 'calories') : 0;
}

function caloriesAfter(before: number | null, added: number | null): number | null {
    return before === null || added === null ? null : roundNutrient(before + added);
}

export function planDays(selection: PlanDaySelection): RecipePlanDay[] {
    const { plan, goals, calories, mealType } = selection;
    const start = plan?.startDate ?? '';
    return Array.from({ length: plan?.durationDays ?? DAYS_IN_WEEK }, (_, index) => {
        const number = index + 1;
        const day = plan?.days.find(item => item.dayNumber === number);
        const date = start.length > 0 ? shiftDay(start, index) : '';
        const selected = selection.selected.includes(number);
        const occupied = selectedSlot(day, selection);
        const replace = selected && occupied !== null && !occupied.blocked && selection.replacements.includes(number);
        const before = caloriesBefore(day, replace, mealType);
        const total = caloriesAfter(before, selected && (occupied === null || replace) ? calories : 0);
        return { number, date, selected, occupied, replace, before, total, goal: calorieGoal(goals, date, plan) };
    });
}

export function changesDay(day: RecipePlanDay): boolean {
    return day.selected && (day.occupied === null || day.replace);
}

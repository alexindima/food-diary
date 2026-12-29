import type { MealPlan } from './meal-plan.data';

export type PersonalPlanDraft = {
    name: string;
    meals: Array<{ day: number; mealType: string; recipeId: string; servings: number }>;
};

export type PersonalPlanPreview = {
    plan: MealPlan;
    revision: string;
    ingredients: Array<{ name: string; amount?: number | null; unit?: string | null; note?: string | null }>;
};

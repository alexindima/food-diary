import type { MealPlan } from './meal-plan.data';

export type PersonalPlanDraft = {
    name: string;
    meals: Array<{ day: number; mealType: string; recipeId: string; servings: number }>;
    products?: Array<{ day: number; mealType: string; productId: string; amount: number; expectedUnit: string; expectedRevision: number }>;
};

export type PersonalPlanPreview = {
    plan: MealPlan;
    revision: string;
    ingredients: Array<{ name: string; amount?: number | null; unit?: string | null; note?: string | null }>;
};

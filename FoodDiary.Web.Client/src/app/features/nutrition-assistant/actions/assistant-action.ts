import type { RecipeImportResult } from '../../../shared/models/recipe-import.data';

export type AssistantIngredient = { name: string; amount: string; stepIndex?: number | null };
export type AssistantMeal = { day: number; mealType: string; title: string; servings: number };
export type AssistantAction = {
    kind: string;
    title: string;
    description: string;
    servings: number;
    ingredients: readonly AssistantIngredient[];
    steps: readonly string[];
    meals: readonly AssistantMeal[];
};

const MEAL_TYPES = new Set(['Breakfast', 'Lunch', 'Dinner', 'Snack']);
export const MAX_SERVINGS = 100;
export const WEEK_LENGTH = 7;
const MAX_INGREDIENTS = 100;
const MAX_NAME = 256;
const MAX_AMOUNT = 128;
const MAX_STEP = 2000;

function validIngredient(item: AssistantIngredient | null): boolean {
    return item !== null && text(item.name, MAX_NAME) && typeof item.amount === 'string' && item.amount.length <= MAX_AMOUNT;
}

function validSlot(meal: AssistantMeal | null): boolean {
    return (
        meal !== null &&
        Number.isInteger(meal.day) &&
        meal.day >= 1 &&
        meal.day <= WEEK_LENGTH &&
        MEAL_TYPES.has(meal.mealType) &&
        text(meal.title, MAX_NAME) &&
        servings(meal.servings)
    );
}

function text(value: unknown, limit: number): value is string {
    return typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
}

function servings(value: number): boolean {
    return Number.isInteger(value) && value > 0 && value <= MAX_SERVINGS;
}

function validShape(action: AssistantAction): boolean {
    return (
        text(action.title, MAX_NAME) &&
        typeof action.description === 'string' &&
        Array.isArray(action.steps) &&
        Array.isArray(action.meals) &&
        Array.isArray(action.ingredients) &&
        action.ingredients.length <= MAX_INGREDIENTS &&
        action.ingredients.every(validIngredient)
    );
}

export function validAction(action: AssistantAction): boolean {
    if (!validShape(action)) {
        return false;
    }
    switch (action.kind) {
        case 'shopping': {
            return action.ingredients.length > 0;
        }
        case 'recipe': {
            return (
                servings(action.servings) &&
                action.ingredients.length > 0 &&
                action.steps.length > 0 &&
                action.steps.every(step => text(step, MAX_STEP))
            );
        }
        case 'meal': {
            return servings(action.servings);
        }
        case 'plan': {
            return validMeals(action.meals);
        }
        default: {
            return false;
        }
    }
}

function validMeals(meals: readonly AssistantMeal[]): boolean {
    if (meals.length === 0 || meals.length > WEEK_LENGTH * MEAL_TYPES.size) {
        return false;
    }
    const slots = new Set<string>();
    for (const meal of meals) {
        if (!validSlot(meal)) {
            return false;
        }
        slots.add(`${meal.day}/${meal.mealType}`);
    }
    return slots.size === meals.length;
}

// Explicit projection keeps model-supplied IDs, totals, publication settings and links out of the editor.
export function personalRecipeDraft(action: AssistantAction): RecipeImportResult {
    return {
        name: action.title.trim(),
        description: action.description.trim() === '' ? null : action.description.trim(),
        steps: action.steps.map(step => step.trim()),
        ingredients: action.ingredients.map(item => ({
            name: item.name.trim(),
            amount: item.amount.trim() === '' ? null : item.amount.trim(),
            stepIndex: item.stepIndex ?? 0,
        })),
        servings: action.servings,
        prepMinutes: null,
        cookMinutes: null,
        authorNutrition: null,
        nutrition: null,
        sourceUrl: null,
    };
}

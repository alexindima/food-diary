import type { Recipe } from '../models/recipe.data';

/** Incomplete recipes can contain a partial sum, even when that sum is zero. */
export function readRecipeCalories(
    recipe: Pick<Recipe, 'totalCalories' | 'manualCalories' | 'unknownNutrients' | 'missingIngredientCount'>,
): number | null {
    const unknown = recipe.unknownNutrients ?? [];
    if (unknown.some(name => /^calories(PerBase)?$/i.test(name)) || (unknown.length === 0 && (recipe.missingIngredientCount ?? 0) > 0)) {
        return null;
    }
    return recipe.manualCalories ?? recipe.totalCalories ?? null;
}

/** Display stored whole-recipe nutrition without changing the recipe used by meals. */
export function recipeNutrientPerServing(value: number, servings: number | null | undefined): number;
export function recipeNutrientPerServing(value: number | null | undefined, servings: number | null | undefined): number | null;
export function recipeNutrientPerServing(value: number | null | undefined, servings: number | null | undefined): number | null {
    if (value === null || value === undefined) {
        return null;
    }
    const count = typeof servings === 'number' && Number.isFinite(servings) && servings >= 1 ? servings : 1;
    return value / count;
}

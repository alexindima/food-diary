import type { PageOf } from '../../../shared/models/page-of.data';
import type { PublicRecipe, PublicRecipeFilters } from '../models/public-recipe.data';

export type CatalogNutrition = { calories: number; protein: number; fat: number; carbs: number; calorieGoal?: number };
export type CatalogResults = { limitedByGoals?: boolean; page: PageOf<PublicRecipe>; remaining: CatalogNutrition | null };

const SNACK_SHARE = 0.1;

export function snackLimit(balance: CatalogNutrition): number {
    return Math.max(0, (balance.calorieGoal ?? balance.calories) * SNACK_SHARE);
}

function usableServing(recipe: PublicRecipe, portions: number): boolean {
    return (
        recipe.missingIngredientCount === 0 &&
        recipe.servings > 0 &&
        Number.isFinite(recipe.servings) &&
        portions > 0 &&
        recipe.unknownNutrients?.some(name => /^(calories|proteins?|fats?|carbs?)(PerBase)?$/i.test(name)) !== true
    );
}
export function searchBudget(balance: CatalogNutrition): CatalogNutrition {
    return {
        calories: Math.max(0, balance.calories),
        protein: Math.max(0, balance.protein),
        fat: Math.max(0, balance.fat),
        carbs: Math.max(0, balance.carbs),
    };
}

export function servingNutrition(recipe: PublicRecipe, portions = 1): CatalogNutrition | null {
    const { servings, totalCalories, totalProteins, totalFats, totalCarbs } = recipe;
    if (
        totalCalories === null ||
        totalProteins === null ||
        totalFats === null ||
        totalCarbs === null ||
        !usableServing(recipe, portions) ||
        ![totalCalories, totalProteins, totalFats, totalCarbs, portions].every(x => Number.isFinite(x) && x >= 0)
    ) {
        return null;
    }
    const serving = (total: number): number => (total / servings) * portions;
    return { calories: serving(totalCalories), protein: serving(totalProteins), fat: serving(totalFats), carbs: serving(totalCarbs) };
}

export function catalogQuery(filters: PublicRecipeFilters, goal: CatalogNutrition | null, snack = false): PublicRecipeFilters {
    if (goal === null) {
        return filters;
    }
    const budget = searchBudget(goal);
    return {
        ...filters,
        smartPortions: true,
        snack,
        snackCalories: snackLimit(goal),
        remainingCalories: budget.calories,
        remainingProtein: budget.protein,
        remainingFat: budget.fat,
        remainingCarbs: budget.carbs,
    };
}

export function catalogSections(result: CatalogResults): Array<{ label: string; recipes: PublicRecipe[] }> {
    const { remaining, page } = result;
    const rows = page.data;
    if (rows.length === 0) {
        return [];
    }
    if (remaining === null) {
        return [{ label: 'ALL', recipes: rows }];
    }
    // The server picks and orders one portion per recipe before paging.
    // Keep those groups intact, including a section that spans two pages.
    const groups = new Map<string, PublicRecipe[]>();
    for (const recipe of rows) {
        const label = recipe.portionGroup === 'protein' ? 'PROTEIN' : recipe.portionGroup === 'balanced' ? 'BALANCED' : 'ENERGY';
        const group = groups.get(label) ?? [];
        group.push(recipe);
        groups.set(label, group);
    }
    return Array.from(groups, ([label, recipes]) => ({ label, recipes }));
}

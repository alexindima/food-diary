import type { PageOf } from '../../../shared/models/page-of.data';
import type { PublicRecipe, PublicRecipeFilters } from '../models/public-recipe.data';

export type CatalogNutrition = { calories: number; protein: number; fat: number; carbs: number };
export type CatalogResults = { limitedByGoals?: boolean; page: PageOf<PublicRecipe>; portions: number; remaining: CatalogNutrition | null };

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

function matches(n: CatalogNutrition, remaining: CatalogNutrition): boolean {
    return n.protein >= remaining.protein && n.fat <= remaining.fat && n.carbs <= remaining.carbs && n.calories <= remaining.calories;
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

export function catalogQuery(filters: PublicRecipeFilters, goal: CatalogNutrition | null, portions = 1): PublicRecipeFilters {
    if (goal === null) {
        return filters;
    }
    const budget = searchBudget(goal);
    return {
        ...filters,
        maxCaloriesPerServing: filters.maxCaloriesPerServing === undefined ? undefined : filters.maxCaloriesPerServing / portions,
        minProteinPerServing: filters.minProteinPerServing === undefined ? undefined : filters.minProteinPerServing / portions,
        remainingCalories: budget.calories / portions,
        // Half portions form one group and follow the requested order across the whole page.
        ...(portions === 1 ? { remainingProtein: budget.protein, remainingFat: budget.fat, remainingCarbs: budget.carbs } : {}),
    };
}

export function catalogSections(result: CatalogResults): Array<{ label: string; recipes: PublicRecipe[] }> {
    const { remaining, page, portions } = result;
    const rows = page.data;
    if (rows.length === 0) {
        return [];
    }
    if (portions < 1) {
        return [{ label: 'HALF', recipes: rows }];
    }
    if (remaining === null) {
        return [{ label: 'ALL', recipes: rows }];
    }
    if (remaining.protein <= 0) {
        return [{ label: 'ENERGY', recipes: rows }];
    }
    const budget = searchBudget(remaining);
    const primary: PublicRecipe[] = [],
        alternatives: PublicRecipe[] = [];
    for (const recipe of rows) {
        const n = servingNutrition(recipe);
        if (n === null) {
            continue;
        }
        if (matches(n, budget)) {
            primary.push(recipe);
        } else {
            alternatives.push(recipe);
        }
    }
    return [
        { label: 'PROTEIN', recipes: primary },
        { label: primary.length > 0 ? 'OTHER' : 'ENERGY', recipes: alternatives },
    ].filter(section => section.recipes.length > 0);
}

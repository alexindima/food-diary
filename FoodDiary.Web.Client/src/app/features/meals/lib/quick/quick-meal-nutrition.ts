import { roundNutrient } from '../../../../shared/lib/nutrition-form.utils';
import { recipeNutrientPerServing } from '../../../../shared/lib/recipe-nutrition-display.utils';
import { readProductNutrient } from '../../../../shared/models/product.data';
import type { QuickMealItem } from './quick-meal.service';

export type QuickMealNutrition = {
    calories: number;
    proteins: number;
    fats: number;
    carbs: number;
    fiber: number;
};

const EMPTY_NUTRITION: QuickMealNutrition = { calories: 0, proteins: 0, fats: 0, carbs: 0, fiber: 0 };

function validPortion(item: QuickMealItem): boolean {
    const base = item.type === 'product' ? item.product.baseAmount : item.recipe.servings;
    return Number.isFinite(item.amount) && item.amount > 0 && Number.isFinite(base) && base > 0;
}

// The diary adds stored values (zero for unknown nutrients). Do not project a precise
// balance from a partial meal, even when only one of its four targets is unknown.
export function hasQuickMealBalanceData(item: QuickMealItem): boolean {
    if (!validPortion(item)) {
        return false;
    }
    if (item.type === 'product') {
        return [
            readProductNutrient(item.product, 'caloriesPerBase'),
            readProductNutrient(item.product, 'proteinsPerBase'),
            readProductNutrient(item.product, 'fatsPerBase'),
            readProductNutrient(item.product, 'carbsPerBase'),
        ].every(Number.isFinite);
    }
    const recipe = item.recipe;
    return (
        (recipe.missingIngredientCount ?? 0) === 0 &&
        recipe.unknownNutrients?.some(name => /^(calories|proteins?|fats?|carbs?)(PerBase)?$/i.test(name)) !== true &&
        [recipe.totalCalories, recipe.totalProteins, recipe.totalFats, recipe.totalCarbs].every(Number.isFinite)
    );
}

export function quickMealItemNutrition(item: QuickMealItem): QuickMealNutrition {
    if (!validPortion(item)) {
        return { ...EMPTY_NUTRITION };
    }
    if (item.type === 'product') {
        const product = item.product;
        const ratio = item.amount / product.baseAmount;
        return {
            calories: product.caloriesPerBase * ratio,
            proteins: product.proteinsPerBase * ratio,
            fats: product.fatsPerBase * ratio,
            carbs: product.carbsPerBase * ratio,
            fiber: product.fiberPerBase * ratio,
        };
    }

    // Recipe quantities are already stored as servings, including entries edited in grams.
    const recipe = item.recipe;
    const scaled = (total: number | null | undefined): number => recipeNutrientPerServing(total ?? 0, recipe.servings) * item.amount;
    return {
        calories: scaled(recipe.totalCalories),
        proteins: scaled(recipe.totalProteins),
        fats: scaled(recipe.totalFats),
        carbs: scaled(recipe.totalCarbs),
        fiber: scaled(recipe.totalFiber),
    };
}

export function quickMealNutrition(items: readonly QuickMealItem[]): QuickMealNutrition {
    const sum = { ...EMPTY_NUTRITION };
    for (const item of items) {
        const value = quickMealItemNutrition(item);
        sum.calories += value.calories;
        sum.proteins += value.proteins;
        sum.fats += value.fats;
        sum.carbs += value.carbs;
        sum.fiber += value.fiber;
    }
    return {
        calories: roundNutrient(sum.calories),
        proteins: roundNutrient(sum.proteins),
        fats: roundNutrient(sum.fats),
        carbs: roundNutrient(sum.carbs),
        fiber: roundNutrient(sum.fiber),
    };
}

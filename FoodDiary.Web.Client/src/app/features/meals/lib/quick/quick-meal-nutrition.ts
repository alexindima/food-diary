import { roundNutrient } from '../../../../shared/lib/nutrition-form.utils';
import { type Product, type ProductNutrient, readProductNutrient } from '../../../../shared/models/product.data';
import type { Recipe } from '../../../../shared/models/recipe.data';
import type { QuickMealItem } from './quick-meal.service';

const NUTRIENTS = ['calories', 'proteins', 'fats', 'carbs', 'fiber'] as const;
type Nutrient = (typeof NUTRIENTS)[number];
type Nutrition = Record<Nutrient, number | null>;
export type QuickMealBalance = Record<Exclude<Nutrient, 'fiber'>, number>;

type ScaledNutrition = Nutrition & { alcohol: number | null };
export type FoodAmount = { amount: number } & (
    | { type: 'product'; product: Pick<Product, ProductNutrient | 'unknownNutrients' | 'baseAmount'> }
    | { type: 'recipe'; recipe: RecipeTotals & Pick<Recipe, 'servings'> }
);
const UNKNOWN: ScaledNutrition = { calories: null, proteins: null, fats: null, carbs: null, fiber: null, alcohol: null };

export function hasQuickMealBalanceData(total: Nutrition): total is Nutrition & QuickMealBalance {
    return total.calories !== null && total.proteins !== null && total.fats !== null && total.carbs !== null;
}

/** Both meal editors add the unrounded amounts before applying diary precision. */
export function scaledMealItemNutrition(item: FoodAmount): ScaledNutrition {
    // The diary scales a product by its base amount and a recipe by its serving count.
    const base = item.type === 'product' ? item.product.baseAmount : item.recipe.servings;
    if (!Number.isFinite(item.amount) || item.amount <= 0 || !Number.isFinite(base) || base <= 0) {
        return UNKNOWN;
    }
    const ratio = item.amount / base;
    if (item.type === 'recipe') {
        return scaledRecipeNutrition(item.recipe, ratio);
    }
    const product = item.product;
    const scale = scaleBy(ratio);
    return {
        calories: scale(readProductNutrient(product, 'caloriesPerBase')),
        proteins: scale(readProductNutrient(product, 'proteinsPerBase')),
        fats: scale(readProductNutrient(product, 'fatsPerBase')),
        carbs: scale(readProductNutrient(product, 'carbsPerBase')),
        fiber: scale(readProductNutrient(product, 'fiberPerBase')),
        alcohol: scale(readProductNutrient(product, 'alcoholPerBase')),
    };
}

function scaleBy(ratio: number): (value: number | null | undefined) => number | null {
    return value => {
        const scaled = typeof value === 'number' ? value * ratio : null;
        return Number.isFinite(scaled) ? scaled : null;
    };
}

type RecipeTotals = Pick<
    Recipe,
    'totalCalories' | 'totalProteins' | 'totalFats' | 'totalCarbs' | 'totalFiber' | 'totalAlcohol' | 'missingIngredientCount'
> & {
    unknownNutrients?: readonly string[] | null;
};

function hasRecipeBasis(recipe: RecipeTotals, ratio: number): boolean {
    // An incomplete ingredient may lack only fiber or alcohol. Older snapshots without
    // field names cannot tell us which values were missing.
    return Number.isFinite(ratio) && ratio > 0 && ((recipe.missingIngredientCount ?? 0) <= 0 || (recipe.unknownNutrients?.length ?? 0) > 0);
}

/** Ratio is relative to the full batch, e.g. 1 / servings for one portion. */
export function scaledRecipeNutrition(recipe: RecipeTotals, ratio: number): ScaledNutrition {
    if (!hasRecipeBasis(recipe, ratio)) {
        return UNKNOWN;
    }
    const unknown = recipe.unknownNutrients ?? [];
    const scale = scaleBy(ratio);
    return {
        calories: unknown.some(name => /^calories(PerBase)?$/i.test(name)) ? null : scale(recipe.totalCalories),
        proteins: unknown.some(name => /^proteins?(PerBase)?$/i.test(name)) ? null : scale(recipe.totalProteins),
        fats: unknown.some(name => /^fats?(PerBase)?$/i.test(name)) ? null : scale(recipe.totalFats),
        carbs: unknown.some(name => /^carbs?(PerBase)?$/i.test(name)) ? null : scale(recipe.totalCarbs),
        fiber: unknown.some(name => /^fiber(PerBase)?$/i.test(name)) ? null : scale(recipe.totalFiber),
        alcohol: unknown.some(name => /^alcohol(PerBase)?$/i.test(name)) ? null : scale(recipe.totalAlcohol),
    };
}

export function quickMealDisplayNutrition(items: readonly FoodAmount[]): Nutrition {
    const total: Nutrition = { calories: 0, proteins: 0, fats: 0, carbs: 0, fiber: 0 };
    for (const item of items) {
        const values = scaledMealItemNutrition(item);
        for (const key of NUTRIENTS) {
            const sum = total[key];
            const value = values[key];
            total[key] = sum === null || value === null ? null : sum + value;
        }
    }
    for (const key of NUTRIENTS) {
        const value = total[key];
        total[key] = value === null ? null : roundNutrient(value);
    }
    return total;
}

export function quickMealItemNutrition(item: QuickMealItem): Nutrition {
    return quickMealDisplayNutrition([item]);
}

// Match the precision of the displayed units before choosing "left" or "over".
export function quickMealDisplayBalance(value: QuickMealBalance): QuickMealBalance {
    const tenthsPerGram = 10;
    const rounded = (amount: number, scale = 1): number => {
        const magnitude = Math.round(Math.abs(amount) * scale) / scale;
        return magnitude > 0 && amount < 0 ? -magnitude : magnitude;
    };
    return {
        calories: rounded(value.calories),
        proteins: rounded(value.proteins, tenthsPerGram),
        fats: rounded(value.fats, tenthsPerGram),
        carbs: rounded(value.carbs, tenthsPerGram),
    };
}

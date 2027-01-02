import type { FavoriteMeal } from '../../../../shared/models/meal.data';
import type { FavoriteProduct, Product } from '../../../../shared/models/product.data';
import type { FavoriteRecipe, Recipe } from '../../../../shared/models/recipe.data';
import { isConsumedQuantity } from '../../../../shared/models/semantics/meal-quantity';
import { type QuickMealItem, quickProductKey, quickRecipeKey } from '../quick/quick-meal.service';
import { type FoodAmount, quickMealDisplayNutrition } from '../quick/quick-meal-nutrition';

export type FavoriteFood = FavoriteProduct | FavoriteRecipe;
export type Favorite = FavoriteFood | FavoriteMeal;
export type Selection = { food: FavoriteFood; amount: number; replace: boolean };
export type Choice = Selection & { selected: boolean };
const SERVINGS = 'FAVORITE_FOODS.SERVINGS';
const GRAMS = 'GENERAL.UNITS.G';

export function favoriteKey(row: FavoriteFood): string {
    return 'productId' in row
        ? quickProductKey({ id: row.productId, measurementRevision: row.measurementRevision })
        : quickRecipeKey({ id: row.recipeId, servingRevision: row.servingRevision });
}

export function portionOf(row: FavoriteFood): number {
    return 'productId' in row ? row.preferredPortionAmount : (row.preferredServings ?? 1);
}

export function portionChoice(food: FavoriteFood): Choice {
    return { food, amount: portionOf(food), replace: false, selected: false };
}

function preview(row: FavoriteFood, amount: number): FoodAmount {
    return 'productId' in row
        ? { type: 'product', product: { ...row, baseAmount: row.baseAmount ?? 0 }, amount }
        : { type: 'recipe', recipe: row, amount };
}

function gramsPerServing(food: FavoriteFood): number | null {
    if ('productId' in food) {
        return null;
    }
    const weight = food.cookedWeightGrams ?? 0;
    return weight > 0 && food.servings > 0 ? weight / food.servings : null;
}

export type PortionRow = Choice & {
    key: string;
    existing: QuickMealItem | undefined;
    stale: boolean;
    saved: boolean;
    standard: number;
    total: number;
    ratio: number | null;
    name: string;
    unit: string;
    grams: number | null;
    valid: boolean;
    calories: number | null;
    combined: number | null;
};

function draftMatch(food: FavoriteFood, items: readonly QuickMealItem[]): Pick<PortionRow, 'existing' | 'stale'> {
    const key = favoriteKey(food);
    const matching = items.filter(item =>
        item.type === 'recipe'
            ? 'recipeId' in food && food.recipeId === item.recipe.id
            : 'productId' in food && food.productId === item.product.id,
    );
    const existing = matching.find(item => item.key === key);
    const stale =
        matching.length > 0 &&
        (existing === undefined ||
            matching.length > 1 ||
            (existing.type === 'product' &&
                'productId' in food &&
                (existing.product.baseUnit.toUpperCase() !== food.baseUnit || existing.product.baseAmount !== food.baseAmount)));
    return { existing, stale };
}

function displayName(food: FavoriteFood): string {
    return food.name ?? ('productId' in food ? food.productName : food.recipeName);
}

export function portionRow(choice: Choice, items: readonly QuickMealItem[]): PortionRow {
    const { food, amount, replace } = choice;
    const { existing, stale } = draftMatch(food, items);
    const key = favoriteKey(food);
    const total = (replace ? 0 : (existing?.amount ?? 0)) + amount;
    const saved = 'productId' in food ? food.hasPreferredPortion === true : (food.preferredServings ?? 0) > 0;
    const standard = portionOf(food);
    const ratio = gramsPerServing(food);
    return {
        ...choice,
        key,
        existing,
        stale,
        saved,
        standard,
        total,
        ratio,
        name: displayName(food),
        unit: 'productId' in food ? `GENERAL.UNITS.${food.baseUnit}` : SERVINGS,
        grams: ratio === null ? null : ratio * amount,
        valid: !stale && isConsumedQuantity(amount) && isConsumedQuantity(total),
        calories: quickMealDisplayNutrition([preview(food, amount)]).calories,
        combined: quickMealDisplayNutrition([preview(food, total)]).calories,
    };
}

type Part = { name: string; unit: string; entry: FoodAmount };
export function draftProjection(
    items: readonly QuickMealItem[],
    rows: readonly PortionRow[],
): { lines: Array<Part & { key: string }>; totals: ReturnType<typeof quickMealDisplayNutrition> } {
    const parts = new Map<string, Part>(
        items.map(item => [
            item.key,
            {
                name: item.type === 'product' ? item.product.name : item.recipe.name,
                unit: item.type === 'product' ? `GENERAL.UNITS.${item.product.baseUnit}` : SERVINGS,
                entry: item,
            },
        ]),
    );
    for (const row of rows) {
        parts.set(row.key, { name: row.name, unit: row.unit, entry: preview(row.food, row.total) });
    }
    const lines = [...parts].map(([key, part]) => ({ key, ...part }));
    return { lines, totals: quickMealDisplayNutrition(lines.map(line => line.entry)) };
}

export function freshProductPortion(food: FavoriteProduct, amount: number, value: Product | null): QuickMealItem | null {
    if (
        value?.id !== food.productId ||
        value.favoriteProductId !== food.id ||
        value.baseUnit.toUpperCase() !== food.baseUnit ||
        value.baseAmount !== food.baseAmount ||
        quickProductKey(value) !== favoriteKey(food) ||
        (value.preferredPortionAmount ?? value.defaultPortionAmount) !== food.preferredPortionAmount ||
        !sameNutrition(preview(food, amount), { type: 'product', product: value, amount })
    ) {
        return null;
    }
    return { key: quickProductKey(value), type: 'product', product: value, amount };
}

export function freshRecipePortion(food: FavoriteRecipe, amount: number, value: Recipe | null): QuickMealItem | null {
    if (
        value?.id !== food.recipeId ||
        value.favoriteRecipeId !== food.id ||
        !sameServing(food, value) ||
        !sameNutrition(preview(food, amount), { type: 'recipe', recipe: value, amount })
    ) {
        return null;
    }
    return { key: quickRecipeKey(value), type: 'recipe', recipe: value, amount };
}

function sameServing(food: FavoriteRecipe, value: Recipe): boolean {
    return (
        (food.servingRevision ?? '').length > 0 &&
        food.servingRevision === value.servingRevision &&
        food.servings === value.servings &&
        (food.cookedWeightGrams ?? null) === (value.cookedWeightGrams ?? null) &&
        (food.preferredServings ?? null) === (value.preferredServings ?? null)
    );
}
function sameNutrition(left: FoodAmount, right: FoodAmount): boolean {
    const a = quickMealDisplayNutrition([left]);
    const b = quickMealDisplayNutrition([right]);
    return a.calories === b.calories && a.proteins === b.proteins && a.carbs === b.carbs && a.fats === b.fats && a.fiber === b.fiber;
}

const HALF = 0.5;
const ONE_AND_HALF = 1.5;
const FACTORS = [HALF, 1, ONE_AND_HALF];
const PRODUCT_STEP = 10;
const WEIGHT_STEP = 5;
const SERVING_STEP = 0.25;
export function portionEditor(row: PortionRow, grams: boolean): { unit: string; ratio: number; step: number; presets: number[] } {
    const { ratio: gramsPerPortion } = row;
    const useGrams = grams && gramsPerPortion !== null;
    const ratio = useGrams ? gramsPerPortion : 1;
    const base = 'productId' in row.food ? row.food.defaultPortionAmount : ratio;
    const step = 'productId' in row.food ? (row.food.baseUnit === 'PCS' ? 1 : PRODUCT_STEP) : useGrams ? WEIGHT_STEP : SERVING_STEP;
    return {
        unit: useGrams ? GRAMS : row.unit,
        ratio,
        step,
        presets: FACTORS.map(factor => base * factor).filter(isConsumedQuantity),
    };
}

import { resolveAiPhotoUnitKey } from '../../../../shared/lib/ai-photo-edit.utils';
import { isIncludedMealAiItem } from '../../../../shared/lib/meal-ai-item.utils';
import { roundNutrient } from '../../../../shared/lib/nutrition-form.utils';
import type { Meal, MealItem } from '../../../../shared/models/meal.data';
import { MeasurementUnit } from '../../../../shared/models/product.data';
import { scaledMealItemNutrition } from '../quick/quick-meal-nutrition';
import { servingMassFromObservation, servingUnitKey } from '../recipe-serving/recipe-display-amount';

const NUTRIENTS = ['calories', 'proteins', 'fats', 'carbs', 'fiber', 'alcohol'] as const;
export type RepeatNutrition = Record<(typeof NUTRIENTS)[number], number | null>;
export type RepeatRow = {
    id: string;
    name: string;
    amount: number;
    unit: string;
    gramsPerUnit: number | null;
    nutrition: RepeatNutrition;
    isRecipe?: boolean;
};

const UNKNOWN: RepeatNutrition = { calories: null, proteins: null, fats: null, carbs: null, fiber: null, alcohol: null };

function recordedNutrition(item: MealItem, amount: number): RepeatNutrition {
    if (item.product !== null) {
        return scaledMealItemNutrition({ type: 'product', product: item.product, amount });
    }
    return item.recipe === null ? UNKNOWN : scaledMealItemNutrition({ type: 'recipe', recipe: item.recipe, amount });
}

export function buildRepeatRows(meal: Meal, translate: (key: string) => string, language: string): RepeatRow[] {
    const nameOf = (...names: Array<string | null | undefined>): string =>
        names.map(name => name?.trim()).find(name => name !== undefined && name.length > 0) ??
        translate('MEAL_DETAIL.SUMMARY.UNKNOWN_ITEM');
    const rows = meal.items.map((item): RepeatRow => {
        const { id, product, recipe, amount } = item;
        const nutrition = recordedNutrition(item, amount);
        if (product !== null) {
            return {
                id,
                name: nameOf(product.name),
                amount,
                unit: translate(`GENERAL.UNITS.${product.baseUnit}`),
                gramsPerUnit: product.baseUnit === MeasurementUnit.G ? 1 : null,
                nutrition,
            };
        }
        const grams = recipe?.snapshotTotalGrams ?? null;
        const mass = servingMassFromObservation(recipe !== null && grams !== null ? grams / recipe.servings : null);
        return {
            id,
            name: nameOf(recipe?.name),
            amount,
            isRecipe: recipe !== null,
            unit: recipe === null ? '' : translate(servingUnitKey(amount, language)),
            gramsPerUnit: mass.kind === 'known' ? mass.gramsPerServing : null,
            nutrition,
        };
    });

    for (const session of meal.aiSessions ?? []) {
        for (const item of session.items) {
            if (!isIncludedMealAiItem(item)) {
                continue;
            }
            const key = resolveAiPhotoUnitKey(item.unit);
            const { id, amount, calories, proteins, fats, carbs, fiber, alcohol } = item;
            rows.push({
                id,
                name: nameOf(item.nameLocal, item.nameEn),
                amount,
                unit: key === null ? item.unit : translate(key),
                gramsPerUnit: key === 'GENERAL.UNITS.G' ? 1 : null,
                nutrition: { calories, proteins, fats, carbs, fiber, alcohol },
            });
        }
    }
    return rows;
}

function savedTotals(meal: Meal): RepeatNutrition {
    return {
        calories: meal.manualCalories ?? meal.totalCalories,
        proteins: meal.manualProteins ?? meal.totalProteins,
        fats: meal.manualFats ?? meal.totalFats,
        carbs: meal.manualCarbs ?? meal.totalCarbs,
        fiber: meal.manualFiber ?? meal.totalFiber,
        alcohol: meal.manualAlcohol ?? meal.totalAlcohol,
    };
}

function roundedTotals(totals: RepeatNutrition, unknown: readonly string[] = [], servings = 1): RepeatNutrition {
    for (const key of NUTRIENTS) {
        const value = totals[key];
        totals[key] = value === null || unknown.includes(`${key}PerBase`) ? null : roundNutrient(value * servings);
    }
    return totals;
}

function addNutrition(totals: RepeatNutrition, nutrition: RepeatNutrition, factor = 1): void {
    for (const key of NUTRIENTS) {
        const sum = totals[key];
        const value = nutrition[key];
        totals[key] = sum === null || value === null || !Number.isFinite(value * factor) ? null : sum + value * factor;
    }
}

/** A map contains final quantities, including any portion multiplier. Missing rows are excluded. */
export function calculateRepeatNutrition(
    meal: Meal,
    rows: readonly RepeatRow[],
    amounts: ReadonlyMap<string, number> | null,
    servings: number,
): RepeatNutrition {
    const unknown = meal.unknownNutrients ?? [];
    if (!meal.isNutritionAutoCalculated || rows.length === 0) {
        return roundedTotals(savedTotals(meal), unknown, servings);
    }
    const totals: RepeatNutrition = { calories: 0, proteins: 0, fats: 0, carbs: 0, fiber: 0, alcohol: 0 };
    const recorded = new Map<string, MealItem>(meal.items.map(item => [item.id, item]));
    for (const row of rows) {
        const amount = amounts === null ? row.amount * servings : amounts.get(row.id);
        if (amount === undefined) {
            continue;
        }
        // The API scales recorded foods from their original bases, but AI values describe the entire row.
        const source = recorded.get(row.id);
        if (source === undefined) {
            addNutrition(totals, row.nutrition, amounts === null ? servings : amount / row.amount);
        } else {
            addNutrition(totals, recordedNutrition(source, amount));
        }
    }
    return roundedTotals(totals, amounts === null ? unknown : []);
}

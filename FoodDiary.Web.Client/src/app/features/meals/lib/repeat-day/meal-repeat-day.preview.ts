import { isIncludedMealAiItem } from '../../../../shared/lib/meal-ai-item.utils';
import { diaryMealPlate } from '../../../../shared/lib/meal-image.util';
import { normalizeMealType } from '../../../../shared/lib/meal-type.util';
import { roundNutrient } from '../../../../shared/lib/nutrition-form.utils';
import type { Meal, MealDaySummary, MealItem } from '../../../../shared/models/meal.data';
import { buildMealItemPreview } from '../../components/detail/meal-detail-lib/meal-detail.mapper';
import type { DayMealChoice, MealRepeatDayRow, MealRepeatDaySummary } from './meal-repeat-day.types';

const AMOUNT_PRECISION = 1_000_000;
export const DAY_REPEAT_LIMIT = 50;
const typeOf = (meal: Meal): string => normalizeMealType(meal.mealType) ?? 'OTHER';

function recordedItemKey({ product, recipe, id }: MealItem): string {
    if (product !== null) {
        return JSON.stringify(['product', product.id, product.baseUnit, product.measurementRevision ?? 0]);
    }
    if (recipe === null) {
        return JSON.stringify(['missing', id]);
    }
    // The saved serving revision covers the original weight and nutrition. Older entries may only carry a weight.
    const grams = recipe.snapshotTotalGrams ?? null;
    const perServing = grams !== null && recipe.servings > 0 ? grams / recipe.servings : null;
    return JSON.stringify(['recipe', recipe.id, recipe.servingRevision ?? null, perServing]);
}

// Matches the API comparison. The server checks again under the owner's write lock.
function composition(meal: Meal, servings: number, selection?: ReadonlyMap<string, number>): string {
    const amounts = new Map<string, number>();
    const add = (key: string, item: { id: string; amount: number }): void => {
        const amount = selection === undefined ? item.amount : selection.get(item.id);
        if (amount === undefined) {
            return;
        }
        amounts.set(key, (amounts.get(key) ?? 0) + amount * servings);
    };
    for (const item of meal.items) {
        add(recordedItemKey(item), item);
    }
    for (const session of meal.aiSessions ?? []) {
        for (const item of session.items) {
            if (!isIncludedMealAiItem(item)) {
                continue;
            }
            add(JSON.stringify([item.nameEn.trim().toLowerCase(), item.unit.trim().toLowerCase()]), item);
        }
    }
    if (amounts.size === 0) {
        const totals = [meal.totalCalories, meal.totalProteins, meal.totalFats, meal.totalCarbs, meal.totalFiber, meal.totalAlcohol];
        return JSON.stringify([typeOf(meal), ...totals.map(value => roundNutrient(value * servings))]);
    }
    return JSON.stringify([
        typeOf(meal),
        ...[...amounts]
            .sort(([left], [right]) => (left < right ? -1 : 1))
            .map(([key, amount]) => [key, Math.round(amount * AMOUNT_PRECISION)]),
    ]);
}

export function matchTargetMeals(
    target: readonly Meal[],
): (meal: Meal, servings: number, selection?: ReadonlyMap<string, number>) => DayMealChoice['match'] {
    const occupied = new Set(target.map(typeOf));
    const duplicates = new Set(target.map(meal => composition(meal, 1)));
    return (meal, servings, selection) => {
        if (!occupied.has(typeOf(meal))) {
            return null;
        }
        return duplicates.has(composition(meal, servings, selection)) ? 'duplicate' : 'occupied';
    };
}

function knownCalories(meal: Meal | MealDaySummary): number | null {
    return meal.unknownNutrients?.includes('caloriesPerBase') === true ? null : meal.totalCalories;
}

export function mealPreviewImage(meal: Meal): { imageUrl: string; placeholder: string } {
    const placeholder = diaryMealPlate(meal.mealType);
    const imageUrl =
        [
            meal.imageUrl,
            ...meal.items.map(item => item.product?.imageUrl ?? item.recipe?.imageUrl),
            ...(meal.aiSessions ?? []).map(session => session.imageUrl),
        ].find(url => (url?.trim().length ?? 0) > 0) ?? placeholder;
    return { imageUrl, placeholder };
}

export function previewRow(choice: DayMealChoice, language: string, translate: (key: string) => string): MealRepeatDayRow {
    const { meal, servings, selected, match } = choice;
    const { imageUrl, placeholder } = mealPreviewImage(meal);
    const parts = buildMealItemPreview(meal, translate, language).map(item => {
        const amount = item.amount * servings;
        const key =
            item.unitKey?.startsWith('MEAL_DETAIL.SERVINGS_') === true
                ? `MEAL_DETAIL.SERVINGS_${new Intl.PluralRules(language).select(amount).toUpperCase()}`
                : item.unitKey;
        return { name: item.name, amount, unit: key === null ? (item.unitText ?? '') : translate(key) };
    });
    return {
        id: meal.id,
        typeKey: `MEAL_TYPES.${typeOf(meal)}`,
        time: choice.time,
        description: parts.length === 0 ? translate('MEAL_LIST.REPEAT_DAY.MANUAL') : parts.map(part => part.name).join(', '),
        imageUrl,
        placeholder,
        parts,
        selected,
        servings,
        match,
        calories: knownCalories(meal) === null ? null : roundNutrient(meal.totalCalories * servings),
    };
}

export function dayRepeatTotals(choices: readonly DayMealChoice[], prior: MealDaySummary | undefined): MealRepeatDaySummary {
    const selected = choices.filter(choice => choice.selected);
    const sum = (key: string, field: 'totalCalories' | 'totalProteins' | 'totalFats' | 'totalCarbs' | 'totalFiber'): number | null =>
        selected.some(({ meal }) => meal.unknownNutrients?.includes(key) === true)
            ? null
            : selected.reduce((result, { meal, servings }) => result + roundNutrient(meal[field] * servings), 0);
    return {
        count: selected.length,
        calories: sum('caloriesPerBase', 'totalCalories'),
        proteins: sum('proteinsPerBase', 'totalProteins'),
        fats: sum('fatsPerBase', 'totalFats'),
        carbs: sum('carbsPerBase', 'totalCarbs'),
        fiber: sum('fiberPerBase', 'totalFiber'),
        priorCalories: prior === undefined ? null : knownCalories(prior),
        priorCount: prior?.mealCount ?? 0,
        goal: prior?.calorieGoal ?? null,
        duplicateCount: choices.filter(item => item.match === 'duplicate').length,
        occupiedCount: choices.filter(item => item.match === 'occupied').length,
    };
}

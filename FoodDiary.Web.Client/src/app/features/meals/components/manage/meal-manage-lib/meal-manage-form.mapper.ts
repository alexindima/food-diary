import { isIncludedMealAiItem } from '../../../../../shared/lib/meal-ai-item.utils';
import { normalizeMealType } from '../../../../../shared/lib/meal-type.util';
import { normalizeSatietyLevel } from '../../../../../shared/lib/satiety-level.utils';
import { imageSelection } from '../../../../../shared/models/image-upload.data';
import {
    type Meal,
    type MealAiSessionManageDto,
    type MealItem,
    type MealItemManageDto,
    type MealManageDto,
    MealSourceType,
} from '../../../../../shared/models/meal.data';
import { productMeasurement } from '../../../../../shared/models/product.data';
import { profileInputFields } from '../../../../../shared/platform/profile-instant';
import { getDateInputValue, getTimeInputValue } from '../../../lib/meal-date-input.utils';
import { recipeServingsFromInput, UNKNOWN_SERVING_MASS } from '../../../lib/recipe-serving/recipe-display-amount';
import type {
    CommittedMealFormValues,
    CommittedMealItemFormValues,
    MealFormValues,
    MealItemFormValues,
    NutritionTotals,
} from './meal-manage.types';

export type MealManageDtoCallbacks = {
    mode: 'create' | 'update';
    aiSessions: MealManageDto['aiSessions'];
    buildDateTime: () => Date;
    manualTotals: NutritionTotals;
};

export type MealManageFormPatchValue = Partial<MealFormValues>;

export function createMealManageFormValue(now = new Date(), zone?: string): CommittedMealFormValues {
    return {
        ...mealInputFields(now, zone),
        mealType: null,
        items: [createMealItemValue()],
        comment: null,
        imageUrl: null,
        isNutritionAutoCalculated: true,
        manualCalories: null,
        manualProteins: null,
        manualFats: null,
        manualCarbs: null,
        manualFiber: null,
        manualAlcohol: null,
        preMealSatietyLevel: null,
        postMealSatietyLevel: null,
    };
}

export function createMealItemValue(
    product?: MealItemFormValues['product'],
    recipe?: null,
    amount?: number | null,
    sourceType?: MealSourceType,
): CommittedMealItemFormValues;
export function createMealItemValue(
    product: MealItemFormValues['product'],
    recipe: MealItemFormValues['recipe'],
    amount: number,
    sourceType?: MealSourceType,
): CommittedMealItemFormValues;
export function createMealItemValue(
    product: MealItemFormValues['product'],
    recipe: MealItemFormValues['recipe'],
    amount: number | null,
    sourceType?: MealSourceType,
): MealItemFormValues;
export function createMealItemValue(
    product: MealItemFormValues['product'] = null,
    recipe: MealItemFormValues['recipe'] = null,
    amount: number | null = null,
    sourceType: MealSourceType = MealSourceType.Product,
): MealItemFormValues {
    return {
        sourceType,
        product,
        recipe,
        amount,
        recipeMass: UNKNOWN_SERVING_MASS,
    };
}

function mealInputFields(instant: Date, zone?: string): { date: string; time: string } {
    return zone === undefined ? { date: getDateInputValue(instant), time: getTimeInputValue(instant) } : profileInputFields(instant, zone);
}

export function buildMealDateTime(dateValue: string, timeValue: string, fallback: Date, original?: Date): Date {
    if (
        original !== undefined &&
        Number.isFinite(original.getTime()) &&
        getDateInputValue(original) === dateValue &&
        getTimeInputValue(original) === timeValue
    ) {
        return original;
    }
    const parsed = new Date(`${dateValue}T${timeValue}`);
    return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

export function findReusableEmptyMealItemIndex(items: readonly MealItemFormValues[]): number {
    return items.findIndex(item => item.product === null && item.recipe === null);
}

export function hasSelectedMealItems(items: readonly MealItemFormValues[], aiSessions: readonly MealAiSessionManageDto[]): boolean {
    return (
        items.some(item => item.product !== null || item.recipe !== null) ||
        aiSessions.some(session => session.items.some(isIncludedMealAiItem))
    );
}

export function buildMealManageDto(formValue: MealFormValues, callbacks: MealManageDtoCallbacks): MealManageDto {
    const image = formValue.imageUrl;
    const cleared = callbacks.mode === 'update' ? null : undefined;
    const isNutritionAutoCalculated = formValue.isNutritionAutoCalculated;

    return {
        date: callbacks.buildDateTime(),
        mealType: formValue.mealType ?? cleared,
        comment: formValue.comment ?? cleared,
        imageUrl: image?.url ?? cleared,
        imageAssetId: image?.assetId ?? cleared,
        items: formValue.items.flatMap(mapMealItem),
        aiSessions: callbacks.aiSessions,
        isNutritionAutoCalculated,
        ...buildManualNutritionPayload(isNutritionAutoCalculated, callbacks.manualTotals),
        preMealSatietyLevel: normalizeSatietyLevel(formValue.preMealSatietyLevel),
        postMealSatietyLevel: normalizeSatietyLevel(formValue.postMealSatietyLevel),
    };
}

export function buildMealManageFormPatchValue(meal: Meal, zone?: string): MealManageFormPatchValue {
    const date = new Date(meal.date);
    return {
        ...mealInputFields(date, zone),
        mealType: normalizeMealType(meal.mealType),
        comment: toNullable(meal.comment),
        imageUrl: imageSelection(toNullable(meal.imageUrl), toNullable(meal.imageAssetId)),
        isNutritionAutoCalculated: meal.isNutritionAutoCalculated,
        ...buildMealManualNutritionPatchValue(meal),
        preMealSatietyLevel: normalizeSatietyLevel(toNullable(meal.preMealSatietyLevel)),
        postMealSatietyLevel: normalizeSatietyLevel(toNullable(meal.postMealSatietyLevel)),
    };
}

export function getMealItemInitialAmount(item: MealItem, recipeDisplayValueFromStoredServings: (item: MealItem) => number): number {
    return item.sourceType === MealSourceType.Recipe ? recipeDisplayValueFromStoredServings(item) : item.amount;
}

export { getDateInputValue, getTimeInputValue } from '../../../lib/meal-date-input.utils';

function mapMealItem(item: MealItemFormValues): MealItemManageDto[] {
    const amount = normalizeItemAmount(item.amount);
    const sourceType = item.sourceType;

    if (sourceType === MealSourceType.Product && item.product !== null) {
        return [{ productId: item.product.id, recipeId: null, amount, origin: 'Manual', ...productMeasurement(item.product) }];
    }

    if (sourceType === MealSourceType.Recipe && item.recipe !== null) {
        return [
            {
                recipeId: item.recipe.id,
                expectedRecipeRevision: item.recipe.servingRevision ?? undefined,
                productId: null,
                amount: recipeServingsFromInput(amount, item.recipeMass, item.originalRecipeServings),
                origin: 'Manual',
            },
        ];
    }

    return [];
}

function normalizeItemAmount(value: unknown): number {
    const parsedAmount = Number(value);
    return parsedAmount === 0 || Number.isNaN(parsedAmount) ? 0 : parsedAmount;
}

function buildManualNutritionPayload(isNutritionAutoCalculated: boolean, manualTotals: NutritionTotals): Partial<MealManageDto> {
    return {
        manualCalories: isNutritionAutoCalculated ? undefined : manualTotals.calories,
        manualProteins: isNutritionAutoCalculated ? undefined : manualTotals.proteins,
        manualFats: isNutritionAutoCalculated ? undefined : manualTotals.fats,
        manualCarbs: isNutritionAutoCalculated ? undefined : manualTotals.carbs,
        manualFiber: isNutritionAutoCalculated ? undefined : manualTotals.fiber,
        manualAlcohol: isNutritionAutoCalculated ? undefined : manualTotals.alcohol,
    };
}

function buildMealManualNutritionPatchValue(meal: Meal): Partial<MealFormValues> {
    const known = (field: string, value: number): number | null => (meal.unknownNutrients?.includes(field) === true ? null : value);
    return {
        manualCalories: meal.manualCalories ?? known('caloriesPerBase', meal.totalCalories),
        manualProteins: meal.manualProteins ?? known('proteinsPerBase', meal.totalProteins),
        manualFats: meal.manualFats ?? known('fatsPerBase', meal.totalFats),
        manualCarbs: meal.manualCarbs ?? known('carbsPerBase', meal.totalCarbs),
        manualFiber: meal.manualFiber ?? known('fiberPerBase', meal.totalFiber),
        manualAlcohol: meal.manualAlcohol ?? known('alcoholPerBase', meal.totalAlcohol),
    };
}

function toNullable<T>(value: T | null | undefined): T | null {
    return value ?? null;
}

import { isMealTypeOption, type MealTypeOption } from '../../../../shared/lib/meal-type.util';
import { MAX_SATIETY_LEVEL, MIN_SATIETY_LEVEL } from '../../../../shared/lib/satiety-level.utils';
import { isRecord } from '../../../../shared/lib/unknown-value.utils';
import { MeasurementUnit, type Product, PRODUCT_NUTRIENT_FIELDS, ProductVisibility } from '../../../../shared/models/product.data';
import { type Recipe, RecipeVisibility } from '../../../../shared/models/recipe.data';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../../shared/models/semantics/meal-quantity';
import type { RecipeServingWeightService } from '../recipe-serving/recipe-serving-weight.service';

export const QUICK_MEAL_SESSION_KEY = 'fooddiary.quick-meal.v1';

export type QuickMealItem = {
    key: string;
    amount: number;
    flashId?: number;
} & ({ type: 'product'; product: Product } | { type: 'recipe'; recipe: Recipe });

export type QuickMealDetails = {
    mealType?: MealTypeOption;
    date: string;
    time: string;
    comment: string;
    preMealSatietyLevel: number | null;
    postMealSatietyLevel: number | null;
};

export type QuickMealDraft = QuickMealDetails & { suggestedMealType: MealTypeOption };

export type SessionDraft = {
    items: QuickMealItem[];
    details: QuickMealDraft;
    operation: { fingerprint: string; key: string } | null;
};

// Keep the editor's source snapshot, never whole recipes, galleries, author notes or publication data.
const COMMON_FIELDS = [
    'id',
    'name',
    'imageUrl',
    'createdAt',
    'visibility',
    'isOwnedByCurrentUser',
    'usageCount',
    'unknownNutrients',
] as const;
const PRODUCT_FIELDS = [
    ...COMMON_FIELDS,
    'productType',
    'measurementRevision',
    'baseUnit',
    'baseAmount',
    'defaultPortionAmount',
    'lastPortionAmount',
    'preferredPortionAmount',
    'qualityScore',
    'qualityGrade',
    ...PRODUCT_NUTRIENT_FIELDS,
] as const satisfies ReadonlyArray<keyof Product>;
const RECIPE_NUMBERS = [
    'snapshotTotalGrams',
    'cookedWeightGrams',
    'totalCalories',
    'totalProteins',
    'totalFats',
    'totalCarbs',
    'totalFiber',
    'totalAlcohol',
    'manualCalories',
    'manualProteins',
    'manualFats',
    'manualCarbs',
    'manualFiber',
    'manualAlcohol',
    'missingIngredientCount',
] as const;
const RECIPE_FIELDS = [
    ...COMMON_FIELDS,
    'servingRevision',
    'servings',
    'isNutritionAutoCalculated',
    ...RECIPE_NUMBERS,
] as const satisfies ReadonlyArray<keyof Recipe>;

export function sessionItem(item: QuickMealItem, weights: RecipeServingWeightService): object {
    const { type, key, amount } = item;
    if (item.type === 'product') {
        return { type, key, amount, product: Object.fromEntries(PRODUCT_FIELDS.map(field => [field, item.product[field]])) };
    }
    const source = item.recipe;
    const recipe = Object.fromEntries(RECIPE_FIELDS.map(field => [field, source[field]]));
    // Keep the selected revision's known weight when dropping the ingredient list.
    // Leave an unavailable weight absent so editing can still retry the lookup.
    if (source.snapshotTotalGrams === undefined && (source.cookedWeightGrams === undefined || source.cookedWeightGrams === null)) {
        const mass = weights.availableServingMass(source);
        if (mass?.kind === 'known') {
            recipe['snapshotTotalGrams'] = mass.gramsPerServing * source.servings;
        }
    }
    return { type, key, amount, recipe };
}

function isSatiety(value: unknown): boolean {
    return (
        value === null || (typeof value === 'number' && Number.isInteger(value) && value >= MIN_SATIETY_LEVEL && value <= MAX_SATIETY_LEVEL)
    );
}

function isKnownMealType(value: unknown): boolean {
    return typeof value === 'string' && isMealTypeOption(value);
}

function isStoredDetails(value: unknown): value is QuickMealDraft {
    if (!isRecord(value)) {
        return false;
    }
    const { mealType, suggestedMealType, date, time, comment, preMealSatietyLevel, postMealSatietyLevel } = value;
    return (
        typeof date === 'string' &&
        typeof time === 'string' &&
        typeof comment === 'string' &&
        isKnownMealType(suggestedMealType) &&
        (mealType === undefined || isKnownMealType(mealType)) &&
        isSatiety(preMealSatietyLevel) &&
        isSatiety(postMealSatietyLevel)
    );
}

function optionalText(value: unknown): boolean {
    return value === undefined || value === null || typeof value === 'string';
}

function isSource(value: unknown): value is Record<string, unknown> {
    return (
        isRecord(value) &&
        typeof value['id'] === 'string' &&
        value['id'].length > 0 &&
        typeof value['name'] === 'string' &&
        optionalText(value['imageUrl']) &&
        typeof value['createdAt'] === 'string' &&
        Number.isFinite(Date.parse(value['createdAt'])) &&
        typeof value['isOwnedByCurrentUser'] === 'boolean' &&
        Number.isFinite(value['usageCount'])
    );
}

function isUnknownList(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((field: unknown) => typeof field === 'string');
}

function validProductFields(source: Record<string, unknown>): boolean {
    const { unknownNutrients, qualityGrade, measurementRevision } = source;
    if (
        unknownNutrients !== undefined &&
        (!isUnknownList(unknownNutrients) || !unknownNutrients.every(field => PRODUCT_NUTRIENT_FIELDS.some(key => key === field)))
    ) {
        return false;
    }
    return (
        (measurementRevision === undefined || Number.isSafeInteger(measurementRevision)) &&
        Number.isFinite(source['qualityScore']) &&
        (qualityGrade === 'green' || qualityGrade === 'yellow' || qualityGrade === 'red')
    );
}

function optionalNumber(value: unknown): boolean {
    return value === undefined || value === null || Number.isFinite(value);
}

function isStoredProduct(value: unknown): value is Omit<Product, 'createdAt'> & { createdAt: string } {
    return (
        isSource(value) &&
        validProductFields(value) &&
        Object.values(MeasurementUnit).some(unit => unit === value['baseUnit']) &&
        Object.values(ProductVisibility).some(mode => mode === value['visibility']) &&
        optionalText(value['productType']) &&
        ['baseAmount', 'defaultPortionAmount', ...PRODUCT_NUTRIENT_FIELDS].every(field => Number.isFinite(value[field])) &&
        optionalNumber(value['lastPortionAmount']) &&
        optionalNumber(value['preferredPortionAmount'])
    );
}

function isStoredRecipe(value: unknown): value is Omit<Recipe, 'steps'> {
    return (
        isSource(value) &&
        Number.isFinite(value['servings']) &&
        optionalText(value['servingRevision']) &&
        Object.values(RecipeVisibility).some(mode => mode === value['visibility']) &&
        typeof value['isNutritionAutoCalculated'] === 'boolean' &&
        (value['unknownNutrients'] === null || value['unknownNutrients'] === undefined || isUnknownList(value['unknownNutrients'])) &&
        RECIPE_NUMBERS.every(field => optionalNumber(value[field]))
    );
}

function readItem(value: unknown): QuickMealItem | null {
    if (!isRecord(value)) {
        return null;
    }
    const { key, amount, type, product, recipe } = value;
    if (typeof key !== 'string' || typeof amount !== 'number' || !(amount > 0 && amount <= MAXIMUM_CONSUMED_QUANTITY)) {
        return null;
    }
    if (type === 'product' && isStoredProduct(product)) {
        return { key, amount, type, product: { ...product, createdAt: new Date(product.createdAt) } };
    }
    if (type === 'recipe' && isStoredRecipe(recipe)) {
        return { key, amount, type, recipe: { ...recipe, steps: [] } };
    }
    return null;
}

function isOperation(value: unknown): value is SessionDraft['operation'] {
    return (
        value === null ||
        (isRecord(value) &&
            typeof value['fingerprint'] === 'string' &&
            typeof value['key'] === 'string' &&
            /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/iu.test(value['key']))
    );
}

export function readSessionDraft(value: unknown, owner: string): SessionDraft | null {
    if (!isRecord(value) || value['owner'] !== owner) {
        return null;
    }
    const { details, items, operation } = value;
    if (!isStoredDetails(details) || !isOperation(operation) || !Array.isArray(items) || items.length === 0) {
        return null;
    }
    const restored = items.map(readItem);
    if (restored.includes(null)) {
        return null;
    }
    return { details, operation, items: restored.filter(item => item !== null) };
}

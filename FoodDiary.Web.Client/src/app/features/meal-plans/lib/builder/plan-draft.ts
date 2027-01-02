import type {
    ItemSelectDialogData,
    ItemSelection,
    ItemSelectResult,
} from '../../../../shared/dialogs/item-select-dialog/item-select-dialog-lib/item-select-dialog.types';
import { roundToEven } from '../../../../shared/lib/nutrition-form.utils';
import { type Product, readProductNutrient } from '../../../../shared/models/product.data';
import type { PersonalPlanDraft } from '../../models/personal-plan';
import { DAYS_IN_WEEK, type NutritionKey } from '../plan-calendar';
import { MAX_SERVINGS, NAME_LIMIT } from '../recipe-plan.facade';
import { plannedNutrition } from '../recipe-plan-preview';

export const MEAL_SLOTS = [
    { type: 'Breakfast', label: 'MEAL_PLANS.MEAL_TYPE.BREAKFAST', icon: 'coffee' },
    { type: 'Lunch', label: 'MEAL_PLANS.MEAL_TYPE.LUNCH', icon: 'wb_sunny' },
    { type: 'Dinner', label: 'MEAL_PLANS.MEAL_TYPE.DINNER', icon: 'restaurant' },
    { type: 'Snack', label: 'MEAL_PLANS.MEAL_TYPE.SNACK', icon: 'local_cafe' },
] as const;
export const PLAN_DAYS = Array.from({ length: DAYS_IN_WEEK }, (_, index) => index + 1);
export const MAX_PRODUCTS = 10;
export const MAX_AMOUNT = 100_000;
const TENTHS = 10;
export type MealSlot = (typeof MEAL_SLOTS)[number]['type'];
export type PlanFood = Exclude<ItemSelection, { type: 'Text' }>;
export type DraftItem = { day: number; mealType: MealSlot; food: PlanFood; amount: number | null };
export type Nutrition = Record<NutritionKey, number | null>;

type PlanPickerTarget = { day: number; mealType: MealSlot; initialTab: PlanFood['type'] };

export function planPickerOptions(rows: DraftItem[], { day, mealType, initialTab }: PlanPickerTarget): ItemSelectDialogData {
    const slot = rows.filter(row => row.day === day && row.mealType === mealType);
    const common = { initialTab, lockInitialTab: true, plan: true };
    if (initialTab === 'Product') {
        const blockedProductIds = slot.flatMap(({ food }) => (food.type === 'Product' ? [food.product.id] : []));
        return { ...common, multiple: true, blockedProductIds, maxItems: MAX_PRODUCTS - blockedProductIds.length, maxAmount: MAX_AMOUNT };
    }
    const current = slot.find(row => row.food.type === 'Recipe')?.food;
    return {
        ...common,
        maxAmount: MAX_SERVINGS,
        occupiedRecipe: current?.type === 'Recipe' ? { id: current.recipe.id, name: current.recipe.name } : undefined,
    };
}

export function addPlanSelection(
    rows: DraftItem[],
    { day, mealType, initialTab }: PlanPickerTarget,
    selection: Exclude<ItemSelectResult, { type: 'Text' }>,
): DraftItem[] {
    const foods = selection.type === 'Multiple' ? selection.items : [selection];
    if (initialTab === 'Recipe' && foods.length !== 1) {
        return rows;
    }
    let staged = rows;
    for (const food of foods) {
        if (food.type !== initialTab || (food.amount !== undefined && !validAmount({ day, mealType, food, amount: food.amount }))) {
            return rows;
        }
        const next = addFood(staged, day, mealType, food);
        if (next === staged) {
            return rows;
        }
        staged = next;
    }
    return staged;
}

export function addFood(rows: DraftItem[], day: number, mealType: MealSlot, food: PlanFood): DraftItem[] {
    const slot = rows.filter(row => row.day === day && row.mealType === mealType);
    if (food.type === 'Product') {
        const products = slot.filter(row => row.food.type === 'Product');
        if (
            products.length >= MAX_PRODUCTS ||
            products.some(row => row.food.type === 'Product' && row.food.product.id === food.product.id)
        ) {
            return rows;
        }
        const { defaultPortionAmount, baseAmount } = food.product;
        return [...rows, { day, mealType, food, amount: food.amount ?? (defaultPortionAmount > 0 ? defaultPortionAmount : baseAmount) }];
    }
    const current = slot.find(row => row.food.type === 'Recipe');
    if (current?.food.type === 'Recipe' && current.food.recipe.id === food.recipe.id) {
        return rows;
    }
    return [...rows.filter(row => row !== current), { day, mealType, food, amount: food.amount ?? 1 }];
}

export function copyDay(rows: DraftItem[], from: number, to: number): DraftItem[] {
    if (!PLAN_DAYS.includes(to) || rows.some(row => row.day === to)) {
        return rows;
    }
    // Spreading a Signal Forms array item would also copy its field identity.
    const copies = rows.filter(row => row.day === from).map(({ mealType, food, amount }) => ({ day: to, mealType, food, amount }));
    return [...rows, ...copies];
}

export function validAmount(row: DraftItem): row is DraftItem & { amount: number } {
    const amount = row.amount;
    return (
        amount !== null &&
        Number.isFinite(amount) &&
        amount > 0 &&
        (row.food.type === 'Product' ? amount <= MAX_AMOUNT : Number.isInteger(amount) && amount <= MAX_SERVINGS)
    );
}

export function buildDraft(name: string, rows: DraftItem[]): PersonalPlanDraft | null {
    if (name.trim().length === 0 || name.length > NAME_LIMIT || rows.length === 0) {
        return null;
    }
    const meals: PersonalPlanDraft['meals'] = [];
    const products: NonNullable<PersonalPlanDraft['products']> = [];
    for (const row of rows) {
        if (!validAmount(row)) {
            return null;
        }
        const { day, mealType, amount, food } = row;
        if (food.type === 'Product') {
            const product = food.product;
            products.push({
                day,
                mealType,
                amount,
                productId: product.id,
                expectedUnit: product.baseUnit,
                expectedRevision: product.measurementRevision ?? 0,
            });
        } else {
            meals.push({ day, mealType, servings: amount, recipeId: food.recipe.id });
        }
    }
    return { name: name.trim(), meals, products };
}

function productNutrition(product: Product, amount: number): Nutrition {
    function scale(value: number | null): number | null {
        return value === null || !(product.baseAmount > 0) ? null : roundToEven(value * (amount / product.baseAmount) * TENTHS) / TENTHS;
    }
    return {
        calories: scale(readProductNutrient(product, 'caloriesPerBase')),
        proteins: scale(readProductNutrient(product, 'proteinsPerBase')),
        fats: scale(readProductNutrient(product, 'fatsPerBase')),
        carbs: scale(readProductNutrient(product, 'carbsPerBase')),
    };
}

export function itemNutrition(row: DraftItem): Nutrition {
    if (!validAmount(row)) {
        return { calories: null, proteins: null, fats: null, carbs: null };
    }
    return row.food.type === 'Product' ? productNutrition(row.food.product, row.amount) : plannedNutrition(row.food.recipe, row.amount);
}

export function totals(entries: ReadonlyArray<Partial<Nutrition>>): Nutrition {
    function sum(key: NutritionKey): number | null {
        let result = 0;
        for (const entry of entries) {
            const value = entry[key];
            if (typeof value !== 'number' || !Number.isFinite(value)) {
                return null;
            }
            result += value;
        }
        return entries.length === 0 ? null : result;
    }
    return { calories: sum('calories'), proteins: sum('proteins'), fats: sum('fats'), carbs: sum('carbs') };
}

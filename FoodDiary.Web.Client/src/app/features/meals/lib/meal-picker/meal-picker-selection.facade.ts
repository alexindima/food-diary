import { computed, Injectable, signal } from '@angular/core';

import { MealSourceType } from '../../../../shared/models/meal.data';
import type { Product } from '../../../../shared/models/product.data';
import type { Recipe } from '../../../../shared/models/recipe.data';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../../shared/models/semantics/meal-quantity';
import { MEAL_MANAGE_MIN_ITEM_AMOUNT } from '../manage/meal-manage.config';
import type { QuickMealItem } from '../quick/quick-meal.service';
import { quickMealDisplayNutrition } from '../quick/quick-meal-nutrition';
import { UNKNOWN_SERVING_MASS } from '../recipe-serving/recipe-display-amount';
import type { MealPickerEntry } from './meal-picker-catalog.facade';

export type MealPickerContext = {
    date: string;
    time: string;
    mealType: string | null;
    calorieOffset: number | null;
    profileClock?: boolean;
    existing?: ReadonlyMap<string, number>;
};

export function pickerFood(entry: MealPickerEntry): QuickMealItem {
    return entry.product !== null
        ? { key: entry.key, type: 'product', product: entry.product, amount: entry.amount }
        : { key: entry.key, type: 'recipe', recipe: entry.recipe, amount: entry.amount };
}

export function pickerItem(
    entry: MealPickerEntry,
): { amount: number; recipeMass: typeof UNKNOWN_SERVING_MASS } & (
    | { sourceType: MealSourceType.Product; product: Product; recipe: null }
    | { sourceType: MealSourceType.Recipe; product: null; recipe: Recipe }
) {
    const common = { amount: entry.amount, recipeMass: UNKNOWN_SERVING_MASS };
    return entry.product !== null
        ? { ...common, sourceType: MealSourceType.Product, product: entry.product, recipe: null }
        : { ...common, sourceType: MealSourceType.Recipe, product: null, recipe: entry.recipe };
}

export function pickerUnit(entry: MealPickerEntry): string {
    return entry.product === null ? 'MEAL_PICKER.SERVING' : `PRODUCT_AMOUNT_UNITS_SHORT.${entry.product.baseUnit.toUpperCase()}`;
}

export function pickerName(entry: MealPickerEntry): string {
    return (entry.product ?? entry.recipe).name;
}

export function validPortion(amount: number): boolean {
    return Number.isFinite(amount) && amount >= MEAL_MANAGE_MIN_ITEM_AMOUNT && amount <= MAXIMUM_CONSUMED_QUANTITY;
}

@Injectable()
export class MealPickerSelectionFacade {
    private readonly rows = signal<ReadonlyMap<string, MealPickerEntry>>(new Map());
    private readonly lastScan = signal<{ entry: MealPickerEntry; previous?: MealPickerEntry } | null>(null);
    public readonly selected = this.rows.asReadonly();
    public readonly items = computed(() => [...this.rows().values()]);
    public readonly totals = computed(() => quickMealDisplayNutrition(this.items().map(pickerFood)));
    public readonly undo = computed(() => {
        const last = this.lastScan();
        return last === null ? null : { name: pickerName(last.entry), amount: last.entry.amount, unit: pickerUnit(last.entry) };
    });

    public set(entry: MealPickerEntry): void {
        if (!validPortion(entry.amount)) {
            return;
        }
        this.lastScan.set(null);
        this.rows.update(current => new Map(current).set(entry.key, entry));
    }

    public remove(key: string): void {
        this.lastScan.set(null);
        const next = new Map(this.rows());
        next.delete(key);
        this.rows.set(next);
    }

    public acceptScan(entry: MealPickerEntry): boolean {
        const previous = this.rows().get(entry.key);
        const amount = (previous?.amount ?? 0) + entry.amount;
        if (!validPortion(entry.amount) || !validPortion(amount)) {
            return false;
        }
        this.set({ ...entry, amount });
        this.lastScan.set({ entry, previous });
        return true;
    }

    public undoScan(): void {
        const last = this.lastScan();
        if (last === null) {
            return;
        }
        if (last.previous === undefined) {
            this.remove(last.entry.key);
        } else {
            this.set(last.previous);
        }
    }
}

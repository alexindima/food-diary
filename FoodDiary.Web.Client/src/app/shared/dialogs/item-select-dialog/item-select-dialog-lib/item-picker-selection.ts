import { computed, Service, signal } from '@angular/core';

import { resolveQuickProductAmount, scaledMealItemNutrition } from '../../../../features/meals/contracts/quick-meal';
import { MeasurementUnit } from '../../../models/product.data';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../models/semantics/meal-quantity';
import type { ItemPickerEntry } from './item-picker-search.service';
import type { ItemSelectDialogData, PickedFood } from './item-select-dialog.types';

export type PickerPortion = { entry: ItemPickerEntry; amount: number | null };
export type PickerTotals = Pick<ReturnType<typeof scaledMealItemNutrition>, 'calories' | 'proteins' | 'fats' | 'carbs'>;
const nutrients = ['calories', 'proteins', 'fats', 'carbs'] as const;
const HALF_SERVING = 0.5;
const GRAM_STEP = 10;
const STEP_PRECISION = 1_000_000;

export function pickerNutrition(entry: ItemPickerEntry, amount: number | null): PickerTotals {
    if (entry.type === 'Product') {
        return scaledMealItemNutrition({ type: 'product', product: entry.product, amount: amount ?? 0 });
    }
    const r = entry.recipe;
    if (r.isNutritionAutoCalculated) {
        return scaledMealItemNutrition({ type: 'recipe', recipe: r, amount: amount ?? 0 });
    }
    return scaledMealItemNutrition({
        type: 'recipe',
        recipe: {
            ...r,
            totalCalories: r.manualCalories ?? r.totalCalories,
            totalProteins: r.manualProteins ?? r.totalProteins,
            totalFats: r.manualFats ?? r.totalFats,
            totalCarbs: r.manualCarbs ?? r.totalCarbs,
        },
        amount: amount ?? 0,
    });
}

export function pickerTotal(portions: readonly PickerPortion[]): PickerTotals {
    const sum: PickerTotals = { calories: 0, proteins: 0, fats: 0, carbs: 0 };
    for (const { entry, amount } of portions) {
        const next = pickerNutrition(entry, amount);
        for (const name of nutrients) {
            const a = sum[name];
            const b = next[name];
            sum[name] = a === null || b === null ? null : a + b;
        }
    }
    return sum;
}

function initialAmount(entry: ItemPickerEntry, options: ItemSelectDialogData): number {
    if (entry.type === 'Recipe') {
        return options.initialRecipeId === entry.recipe.id ? (options.initialAmount ?? 1) : 1;
    }
    const product = entry.product;
    if (options.initialAmount !== undefined && (options.initialProductUnit ?? options.requiredUnit) === product.baseUnit) {
        return options.initialAmount;
    }
    return resolveQuickProductAmount(product);
}

export function portionStep(entry: ItemPickerEntry, plan: boolean): number {
    if (entry.type === 'Recipe') {
        return plan ? 1 : HALF_SERVING;
    }
    return entry.product.baseUnit === MeasurementUnit.PCS ? 1 : GRAM_STEP;
}

function confirmed(portion: PickerPortion, max: number, plan: boolean): PickedFood | null {
    const { entry, amount } = portion;
    if (amount === null || !Number.isFinite(amount) || amount <= 0 || amount > max) {
        return null;
    }
    if (entry.type === 'Product') {
        return { type: 'Product', product: entry.product, amount };
    }
    if (plan && !Number.isInteger(amount)) {
        return null;
    }
    return { type: 'Recipe', recipe: entry.recipe, amount };
}

function unavailableReason(entry: ItemPickerEntry, opts: ItemSelectDialogData): string | null {
    if (entry.type === 'Recipe') {
        if (entry.recipe.id === opts.excludedRecipeId || opts.requiredUnit !== undefined) {
            return 'ITEM_PICKER.UNAVAILABLE';
        }
        return entry.recipe.id === opts.occupiedRecipe?.id ? 'ITEM_PICKER.ALREADY' : null;
    }
    if (opts.requiredUnit !== undefined && entry.product.baseUnit !== opts.requiredUnit) {
        return 'ITEM_PICKER.WRONG_UNIT';
    }
    return opts.blockedProductIds?.includes(entry.product.id) === true ? 'ITEM_PICKER.ALREADY' : null;
}

@Service()
export class ItemPickerSelection {
    public readonly options = signal<ItemSelectDialogData>({});
    public readonly portions = signal<readonly PickerPortion[]>([]);
    public readonly expanded = signal<string | null>(null);
    public readonly max = computed(() => this.options().maxAmount ?? MAXIMUM_CONSUMED_QUANTITY);
    public readonly byKey = computed(() => new Map(this.portions().map(p => [p.entry.key, p])));
    public readonly total = computed(() => pickerTotal(this.portions()));
    public readonly confirmed = computed(() => {
        const items: PickedFood[] = [];
        for (const portion of this.portions()) {
            const food = this.validated(portion);
            if (food === null || this.blocked(portion.entry) !== null) {
                return [];
            }
            items.push(food);
        }
        return items;
    });
    public readonly invalid = computed(() => this.portions().length > 0 && this.confirmed().length === 0);

    public validated(portion: PickerPortion): PickedFood | null {
        return confirmed(portion, this.max(), this.options().plan === true);
    }

    public blocked(entry: ItemPickerEntry): string | null {
        const opts = this.options();
        if (opts.lockInitialTab === true && entry.type !== (opts.initialTab ?? 'Product')) {
            return 'ITEM_PICKER.UNAVAILABLE';
        }
        const reason = unavailableReason(entry, opts);
        if (reason !== null) {
            return reason;
        }
        if (!this.byKey().has(entry.key) && opts.maxItems !== undefined && this.portions().length >= opts.maxItems) {
            return 'ITEM_PICKER.LIMIT';
        }
        return null;
    }

    public select(entry: ItemPickerEntry, toggle = false): void {
        if (this.byKey().has(entry.key)) {
            if (toggle) {
                this.portions.update(rows => rows.filter(p => p.entry.key !== entry.key));
                if (this.expanded() === entry.key) {
                    this.expanded.set(null);
                }
            } else {
                this.expanded.update(open => (open === entry.key ? null : entry.key));
            }
            return;
        }
        if (this.blocked(entry) !== null) {
            return;
        }
        const portion = { entry, amount: initialAmount(entry, this.options()) };
        this.portions.update(rows => (this.options().multiple === true ? [...rows, portion] : [portion]));
        this.expanded.set(this.options().hideAmount === true ? null : entry.key);
    }

    public change(key: string, value: string | number | null): void {
        this.portions.update(rows => rows.map(p => (p.entry.key === key ? { ...p, amount: typeof value === 'number' ? value : null } : p)));
    }

    public step(entry: ItemPickerEntry, direction: 1 | -1): void {
        const amount = this.byKey().get(entry.key)?.amount ?? 0;
        const step = portionStep(entry, this.options().plan === true);
        const next = Math.round((amount + direction * step) * STEP_PRECISION) / STEP_PRECISION;
        if (next > 0) {
            this.change(entry.key, Math.min(next, this.max()));
        }
    }
}

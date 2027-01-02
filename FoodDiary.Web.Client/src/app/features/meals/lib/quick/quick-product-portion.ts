import { computed, inject, type Signal } from '@angular/core';

import type { Product } from '../../../../shared/models/product.data';
import { isConsumedQuantity } from '../../../../shared/models/semantics/meal-quantity';
import { matchesProductMeasurement, QuickMealService, quickProductKey } from './quick-meal.service';
import { hasQuickMealBalanceData, quickMealDisplayNutrition, scaledMealItemNutrition } from './quick-meal-nutrition';
import { injectPortionBalance, type PortionBalance } from './quick-portion-balance';

export type ProductPortionDraft = PortionBalance & {
    readonly currentAmount: Signal<number>;
    readonly totalAmount: Signal<number | null>;
    readonly nutrition: Signal<ReturnType<typeof scaledMealItemNutrition>>;
    readonly hasOtherItems: Signal<boolean>;
    readonly conflict: Signal<boolean>;
    readonly saving: Signal<boolean>;
    readonly valid: Signal<boolean>;
    readonly apply: () => boolean;
    readonly remove: () => boolean;
};

/** Open against one exact product row. Other draft rows may still change and must contribute to the preview. */
export function injectProductPortionDraft(
    product: Signal<Product>,
    amount: Signal<number | null>,
    mode: Signal<'add' | 'replace'>,
): ProductPortionDraft {
    const draft = inject(QuickMealService);
    const active = draft.captureDraftSession();
    const source = product();
    const original = draft.items().find(row => row.type === 'product' && row.product.id === source.id);
    const others = computed(() => draft.items().filter(row => row !== original));
    // A fresh catalog lookup may update a stale list snapshot before the first portion is entered.
    // Existing amounts, however, can only be edited in the measurement they were recorded in.
    const conflict = computed(
        () =>
            !active() ||
            source.id !== product().id ||
            (original !== undefined && (!matchesProductMeasurement(original, product()) || !draft.items().includes(original))) ||
            others().some(row => row.type === 'product' && row.product.id === source.id),
    );
    const currentAmount = computed(() => (conflict() ? 0 : (original?.amount ?? 0)));
    const totalAmount = computed(() => {
        const input = amount();
        if (!isConsumedQuantity(input) || conflict() || (original === undefined && mode() === 'replace')) {
            return null;
        }
        const total = mode() === 'add' ? currentAmount() + input : input;
        return isConsumedQuantity(total) ? total : null;
    });
    const valid = computed(() => !draft.isSaving() && product().id.length > 0 && totalAmount() !== null);
    const nutrition = computed(() => {
        const input = amount();
        return scaledMealItemNutrition({ type: 'product', product: product(), amount: isConsumedQuantity(input) ? input : 0 });
    });
    const preview = (final: number | null): ReturnType<typeof quickMealDisplayNutrition> | null => {
        if (final === null) {
            return null;
        }
        if (final === 0) {
            return quickMealDisplayNutrition(others());
        }
        return quickMealDisplayNutrition([
            ...others(),
            { key: quickProductKey(product()), type: 'product', product: product(), amount: final },
        ]);
    };
    const before = computed(() => preview(mode() === 'add' ? currentAmount() : 0));
    const after = computed(() => preview(totalAmount()));

    // Temporarily clearing the input should not discard and refetch the same diary day.
    const complete = computed(() => {
        const base = scaledMealItemNutrition({ type: 'product', product: product(), amount: 1 });
        return !conflict() && hasQuickMealBalanceData(base) && hasQuickMealBalanceData(quickMealDisplayNutrition(others()));
    });
    return {
        ...injectPortionBalance(draft, { before, after }, complete, active),
        currentAmount,
        totalAmount,
        nutrition,
        hasOtherItems: computed(() => others().length > 0),
        conflict,
        valid,
        saving: draft.isSaving,
        apply(): boolean {
            const final = totalAmount();
            if (final === null || !valid()) {
                return false;
            }
            if (original !== undefined) {
                return draft.setProductPortionWithUndo(original, product(), final, mode());
            }
            return draft.addProductWithUndo(product(), final);
        },
        remove(): boolean {
            if (original === undefined || conflict() || draft.isSaving()) {
                return false;
            }
            draft.removeItem(original.key);
            return true;
        },
    };
}

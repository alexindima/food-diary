import { computed, inject, type Signal } from '@angular/core';

import { UserService } from '../../../../shared/api/user.service';
import { formatDateInputValue } from '../../../../shared/lib/local-date.utils';
import type { Product } from '../../../../shared/models/product.data';
import { isConsumedQuantity } from '../../../../shared/models/semantics/meal-quantity';
import { injectProfileCalendarDay } from '../../../../shared/platform/profile-calendar-day';
import { matchesProductMeasurement, QuickMealService, quickProductKey } from './quick-meal.service';
import { injectMealDayBalance, remainingAfterMeal } from './quick-meal-balance.facade';
import {
    hasQuickMealBalanceData,
    type QuickMealBalance,
    quickMealDisplayBalance,
    quickMealDisplayNutrition,
    scaledMealItemNutrition,
} from './quick-meal-nutrition';

type PortionBalance = {
    readonly day: Signal<string | undefined>;
    readonly today: Signal<boolean>;
    readonly goals: Signal<QuickMealBalance | null>;
    readonly remaining: Signal<QuickMealBalance | null>;
    readonly failed: Signal<boolean>;
    readonly loading: Signal<boolean>;
    readonly incomplete: Signal<boolean>;
    readonly refresh: () => void;
};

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
    const totals = computed(() => {
        const final = totalAmount();
        if (final === null) {
            return null;
        }
        return quickMealDisplayNutrition([
            ...others(),
            { key: quickProductKey(product()), type: 'product', product: product(), amount: final },
        ]);
    });

    // Temporarily clearing the input should not discard and refetch the same diary day.
    const complete = computed(() => {
        const base = scaledMealItemNutrition({ type: 'product', product: product(), amount: 1 });
        return !conflict() && hasQuickMealBalanceData(base) && hasQuickMealBalanceData(quickMealDisplayNutrition(others()));
    });
    return {
        ...injectPortionBalance(draft, totals, complete, active),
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

function injectPortionBalance(
    draft: QuickMealService,
    totals: Signal<ReturnType<typeof quickMealDisplayNutrition> | null>,
    complete: Signal<boolean>,
    active: Signal<boolean>,
): PortionBalance {
    const user = inject(UserService).user;
    const profileDay = injectProfileCalendarDay(computed(() => user()?.timeZoneId));
    const calendarToday = computed(() => formatDateInputValue(profileDay()));
    const diary = injectMealDayBalance(() => (draft.hasItems() ? draft.details() : { profileDay: calendarToday() }), complete, active);
    const remaining = computed(() => {
        const balance = diary.result();
        const meal = totals();
        if (balance === null || balance === 'incomplete' || meal === null || !hasQuickMealBalanceData(meal)) {
            return null;
        }
        return quickMealDisplayBalance(remainingAfterMeal(balance, meal));
    });

    return {
        remaining,
        goals: computed(() => {
            const balance = diary.result();
            return balance === null || balance === 'incomplete' ? null : (balance.goals ?? null);
        }),
        today: computed(() => diary.day() === calendarToday()),
        day: diary.day,
        failed: diary.failed,
        loading: diary.loading,
        incomplete: computed(() => !complete() || diary.result() === 'incomplete'),
        refresh: diary.refresh,
    };
}

import { computed, inject, type Signal } from '@angular/core';

import { UserService } from '../../../../shared/api/user.service';
import { formatDateInputValue } from '../../../../shared/lib/local-date.utils';
import { injectProfileCalendarDay } from '../../../../shared/platform/profile-calendar-day';
import type { QuickMealService } from './quick-meal.service';
import { injectMealDayBalance, remainingAfterMeal } from './quick-meal-balance.facade';
import {
    hasQuickMealBalanceData,
    type QuickMealBalance,
    quickMealDisplayBalance,
    type quickMealDisplayNutrition,
} from './quick-meal-nutrition';

type Nutrition = ReturnType<typeof quickMealDisplayNutrition> | null;

export type PortionBalance = {
    readonly day: Signal<string | undefined>;
    readonly today: Signal<boolean>;
    readonly goals: Signal<QuickMealBalance | null>;
    readonly before: Signal<QuickMealBalance | null>;
    readonly remaining: Signal<QuickMealBalance | null>;
    readonly failed: Signal<boolean>;
    readonly loading: Signal<boolean>;
    readonly incomplete: Signal<boolean>;
    readonly refresh: () => void;
};

export function injectPortionBalance(
    draft: QuickMealService,
    preview: { before: Signal<Nutrition>; after: Signal<Nutrition> },
    complete: Signal<boolean>,
    active: Signal<boolean>,
): PortionBalance {
    const user = inject(UserService).user;
    const profileDay = injectProfileCalendarDay(computed(() => user()?.timeZoneId));
    const calendarToday = computed(() => formatDateInputValue(profileDay()));
    const diary = injectMealDayBalance(() => (draft.hasItems() ? draft.details() : { profileDay: calendarToday() }), complete, active);
    const left = (meal: Nutrition): QuickMealBalance | null => {
        const balance = diary.result();
        if (balance === null || balance === 'incomplete' || meal === null || !hasQuickMealBalanceData(meal)) {
            return null;
        }
        return quickMealDisplayBalance(remainingAfterMeal(balance, meal));
    };
    return {
        before: computed(() => left(preview.before())),
        remaining: computed(() => left(preview.after())),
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

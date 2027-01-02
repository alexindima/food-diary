import { computed, inject, Injectable, type Signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';

import { AuthService } from '../../../../services/auth.service';
import { UserService } from '../../../../shared/api/user.service';
import { formatDateInputValue } from '../../../../shared/lib/local-date.utils';
import { roundNutrient } from '../../../../shared/lib/nutrition-form.utils';
import { dateInProfileZone, profileDayFormatter } from '../../../../shared/platform/profile-calendar-day';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';
import { DAILY_NUTRITION, type DailyBalance, type DailyNutritionResult } from '../../../statistics/contracts/daily-nutrition';
import { getDateInputValue, getTimeInputValue, isExistingMealLocalDateTime } from '../meal-date-input.utils';
import { QuickMealService } from './quick-meal.service';
import { hasQuickMealBalanceData, type QuickMealBalance, quickMealDisplayNutrition } from './quick-meal-nutrition';

type MealDayBalance = {
    readonly calendar: Signal<Intl.DateTimeFormat | null>;
    readonly day: Signal<string | undefined>;
    readonly result: Signal<DailyNutritionResult>;
    readonly failed: Signal<boolean>;
    readonly loading: Signal<boolean>;
    refresh: () => void;
};

export function injectMealDayBalance(
    details: () => { date: string; time: string; original?: string | Date | null; profileClock?: boolean } | { profileDay: string },
    complete: Signal<boolean>,
    enabled: () => boolean = () => true,
): MealDayBalance {
    const auth = inject(AuthService);
    const profiles = inject(UserService);
    const invalidation = inject(NutritionDataInvalidationService);
    const readDay = inject(DAILY_NUTRITION);

    const owner = computed(() => (auth.isAuthenticated() && enabled() ? auth.getUserId() : null));
    const profile = computed(() => {
        const user = profiles.user();
        return user?.id === owner() ? user : null;
    });
    const bootstrap = rxResource({
        params: () => (profile() === null ? (owner() ?? undefined) : undefined),
        stream: ({ params }) => profiles.getInfoSilently().pipe(map(user => user?.id === params)),
    });
    const zone = computed(() => profile()?.timeZoneId);
    const calendar = computed(() => profileDayFormatter(zone()));
    const profileZone = computed(() => calendar()?.resolvedOptions().timeZone);
    const day = computed(() => {
        const when = details();
        if ('profileDay' in when) {
            return when.profileDay;
        }
        const { date, time, original, profileClock } = when;
        const formatter = calendar();
        if (profileClock === true) {
            return isExistingMealLocalDateTime(date, time, profileZone()) ? date : undefined;
        }
        if (!isExistingMealLocalDateTime(date, time)) {
            return undefined;
        }
        // Quick drafts still use the device clock. Statistics group them by the profile's calendar.
        if (formatter === null) {
            return date;
        }
        const recorded = original === null || original === undefined ? null : new Date(original);
        const instant = recorded !== null && matchesLocalTime(recorded, date, time) ? recorded : new Date(`${date}T${time}`);
        return formatDateInputValue(dateInProfileZone(formatter, instant.getTime()));
    });
    const canRead = computed(() => profile() !== null && complete());
    const balance = rxResource({
        params: () => {
            const selected = day();
            if (selected === undefined || !canRead()) {
                return undefined;
            }
            return {
                day: selected,
                owner: owner(),
                zone: profileZone() ?? new Intl.DateTimeFormat().resolvedOptions().timeZone,
                revision: invalidation.statisticsVersion(),
            };
        },
        stream: ({ params }) => readDay(new Date(`${params.day}T00:00`), params.zone),
    });

    const loading = computed(() => bootstrap.isLoading() || balance.isLoading());
    const failed = computed(
        () => bootstrap.error() !== undefined || (bootstrap.hasValue() && !bootstrap.value()) || balance.error() !== undefined,
    );
    const dayResult = computed(() => (canRead() && !loading() && balance.hasValue() ? balance.value() : null));
    return {
        calendar,
        day,
        result: dayResult,
        failed,
        loading,
        refresh(): void {
            if (profile() === null) {
                bootstrap.reload();
            } else {
                balance.reload();
            }
        },
    };
}

function matchesLocalTime(recorded: Date, date: string, time: string): boolean {
    return getDateInputValue(recorded) === date && getTimeInputValue(recorded) === time;
}

export function remainingAfterMeal(balance: DailyBalance, meal: QuickMealBalance): QuickMealBalance {
    return {
        calories: roundNutrient(balance.calories - meal.calories),
        proteins: roundNutrient(balance.protein - meal.proteins),
        fats: roundNutrient(balance.fat - meal.fats),
        carbs: roundNutrient(balance.carbs - meal.carbs),
    };
}

@Injectable()
export class QuickMealBalanceFacade {
    private readonly draft = inject(QuickMealService);
    public readonly totals = computed(() => quickMealDisplayNutrition(this.draft.items()));
    public readonly complete = computed(() => hasQuickMealBalanceData(this.totals()));
    private readonly diary = injectMealDayBalance(this.draft.details, this.complete, this.draft.hasItems);
    public readonly loading = this.diary.loading;
    public readonly failed = this.diary.failed;
    public readonly incompleteDay = computed(() => this.diary.result() === 'incomplete');
    public readonly remaining = computed<QuickMealBalance | null>(() => {
        const balance = this.diary.result();
        const meal = this.totals();
        if (balance === null || balance === 'incomplete' || !hasQuickMealBalanceData(meal)) {
            return null;
        }
        return remainingAfterMeal(balance, meal);
    });

    public refresh(): void {
        this.diary.refresh();
    }
}

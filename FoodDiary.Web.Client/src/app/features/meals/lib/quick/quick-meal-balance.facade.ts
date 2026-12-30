import { computed, inject, Injectable } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';

import { AuthService } from '../../../../services/auth.service';
import { UserService } from '../../../../shared/api/user.service';
import { formatDateInputValue } from '../../../../shared/lib/local-date.utils';
import { roundNutrient } from '../../../../shared/lib/nutrition-form.utils';
import { dateInProfileZone, profileDayFormatter } from '../../../../shared/platform/profile-calendar-day';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';
import { DAILY_NUTRITION } from '../../../statistics/contracts/daily-nutrition';
import { isExistingMealLocalDateTime } from '../meal-date-input.utils';
import { QuickMealService } from './quick-meal.service';
import { hasQuickMealBalanceData, type QuickMealBalance, quickMealDisplayNutrition } from './quick-meal-nutrition';

@Injectable()
export class QuickMealBalanceFacade {
    private readonly draft = inject(QuickMealService);
    private readonly auth = inject(AuthService);
    private readonly profiles = inject(UserService);
    private readonly invalidation = inject(NutritionDataInvalidationService);
    private readonly readDay = inject(DAILY_NUTRITION);

    private readonly owner = computed(() => (this.auth.isAuthenticated() && this.draft.hasItems() ? this.auth.getUserId() : null));
    private readonly profile = computed(() => {
        const user = this.profiles.user();
        return user?.id === this.owner() ? user : null;
    });
    private readonly bootstrap = rxResource({
        params: () => (this.profile() === null ? (this.owner() ?? undefined) : undefined),
        stream: ({ params }) => this.profiles.getInfoSilently().pipe(map(user => user?.id === params)),
    });
    private readonly zone = computed(() => this.profile()?.timeZoneId);
    private readonly calendar = computed(() => profileDayFormatter(this.zone()));
    private readonly day = computed(() => {
        const { date, time } = this.draft.details();
        if (!isExistingMealLocalDateTime(date, time)) {
            return undefined;
        }
        // The editor submits the device-local instant. Statistics group it by the profile's calendar.
        const calendar = this.calendar();
        return calendar === null ? date : formatDateInputValue(dateInProfileZone(calendar, new Date(`${date}T${time}`).getTime()));
    });
    public readonly totals = computed(() => quickMealDisplayNutrition(this.draft.items()));
    public readonly complete = computed(() => hasQuickMealBalanceData(this.totals()));
    private readonly canRead = computed(() => this.profile() !== null && this.complete());
    private readonly balance = rxResource({
        params: () => {
            const day = this.day();
            if (day === undefined || !this.canRead()) {
                return undefined;
            }
            return {
                day,
                owner: this.owner(),
                zone: this.calendar()?.resolvedOptions().timeZone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone,
                revision: this.invalidation.statisticsVersion(),
            };
        },
        stream: ({ params }) => this.readDay(new Date(`${params.day}T00:00`), params.zone),
    });

    public readonly loading = computed(() => this.bootstrap.isLoading() || this.balance.isLoading());
    public readonly failed = computed(
        () =>
            this.bootstrap.error() !== undefined ||
            (this.bootstrap.hasValue() && !this.bootstrap.value()) ||
            this.balance.error() !== undefined,
    );
    private readonly dayResult = computed(() =>
        this.canRead() && !this.loading() && this.balance.hasValue() ? this.balance.value() : null,
    );
    public readonly incompleteDay = computed(() => this.dayResult() === 'incomplete');
    public readonly remaining = computed<QuickMealBalance | null>(() => {
        const balance = this.dayResult();
        const meal = this.totals();
        if (balance === null || balance === 'incomplete' || !hasQuickMealBalanceData(meal)) {
            return null;
        }
        return {
            calories: roundNutrient(balance.calories - meal.calories),
            proteins: roundNutrient(balance.protein - meal.proteins),
            fats: roundNutrient(balance.fat - meal.fats),
            carbs: roundNutrient(balance.carbs - meal.carbs),
        };
    });

    public refresh(): void {
        if (this.profile() === null) {
            this.bootstrap.reload();
        } else {
            this.balance.reload();
        }
    }
}

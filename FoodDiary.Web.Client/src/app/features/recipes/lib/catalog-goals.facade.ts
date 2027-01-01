import { computed, inject, Injectable, linkedSignal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';

import { AuthService } from '../../../services/auth.service';
import { UserService } from '../../../shared/api/user.service';
import { injectProfileCalendarDay, profileDayFormatter } from '../../../shared/platform/profile-calendar-day';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { DAILY_NUTRITION, type DailyNutritionResult } from '../../statistics/contracts/daily-nutrition';
import type { CatalogNutrition } from './catalog-nutrition';

@Injectable()
export class CatalogGoalsFacade {
    private readonly auth = inject(AuthService);
    private readonly profiles = inject(UserService);
    private readonly invalidation = inject(NutritionDataInvalidationService);
    private readonly readDay = inject(DAILY_NUTRITION);

    private readonly owner = computed(() => (this.auth.isAuthenticated() ? this.auth.getUserId() : null));
    private readonly profile = computed(() => {
        const user = this.profiles.user();
        return user?.id === this.owner() ? user : null;
    });
    // Direct entry to the public catalog may precede the signed-in shell's profile load.
    private readonly bootstrap = rxResource({
        params: () => (this.profile() === null ? (this.owner() ?? undefined) : undefined),
        stream: ({ params }) => this.profiles.getInfoSilently().pipe(map(user => user?.id === params)),
    });
    public readonly zone = computed(() => this.profile()?.timeZoneId);
    public readonly day = injectProfileCalendarDay(this.zone);
    private readonly balance = rxResource({
        params: () => {
            const user = this.profile();
            if (user === null) {
                return undefined;
            }
            return {
                owner: user.id,
                day: this.day(),
                zone: profileDayFormatter(this.zone())?.resolvedOptions().timeZone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone,
                revision: this.invalidation.statisticsVersion(),
            };
        },
        stream: ({ params }) => this.readDay(params.day, params.zone),
    });

    public readonly loading = computed(() => this.bootstrap.isLoading() || this.balance.isLoading());
    public readonly failed = computed(
        () =>
            this.bootstrap.error() !== undefined ||
            this.balance.error() !== undefined ||
            (this.bootstrap.hasValue() && !this.bootstrap.value()),
    );
    // Keep the display stable during invalidation. Only fresh values may drive serving recommendations.
    private readonly dayResult = linkedSignal<string | null, DailyNutritionResult | undefined>({
        source: () => {
            const owner = this.profile()?.id;
            return owner === undefined ? null : JSON.stringify([owner, this.day().getTime(), this.zone()]);
        },
        computation: (scope, previous) => {
            if (scope === null || this.failed()) {
                return undefined;
            }
            if (this.loading()) {
                return previous?.source === scope ? previous.value : undefined;
            }
            return this.balance.hasValue() ? this.balance.value() : undefined;
        },
    });
    public readonly displayed = this.dayResult.asReadonly();
    public readonly incompleteDay = computed(() => this.dayResult() === 'incomplete');
    public readonly remaining = computed<CatalogNutrition | null>(() => {
        const result = this.dayResult();
        if (this.loading()) {
            return null;
        }
        return result === 'incomplete' ? null : (result ?? null);
    });

    public refresh(): void {
        if (this.profile() === null) {
            this.bootstrap.reload();
        } else {
            this.balance.reload();
        }
    }
}

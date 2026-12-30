import { computed, inject, Injectable, linkedSignal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { forkJoin, map, of } from 'rxjs';

import { UserService } from '../../../shared/api/user.service';
import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { injectProfileCalendarDay } from '../../../shared/platform/profile-calendar-day';
import { MealPlanFacade } from './meal-plan.facade';
import { MealPlanDiaryFacade } from './meal-plan-diary.facade';
import { currentNumber, dateSpan, DAYS_IN_WEEK, menuDays, type PlanView, shiftDay, todayKey } from './plan-calendar';

@Injectable()
export class PlanMenuFacade {
    private readonly plans = inject(MealPlanFacade);
    private readonly diary = inject(MealPlanDiaryFacade);
    private readonly users = inject(UserService);
    private readonly localDay = injectProfileCalendarDay(computed(() => this.users.user()?.timeZoneId));
    private readonly language = injectCurrentLanguage();
    public readonly today = computed(() => todayKey(this.localDay()));
    public readonly plan = this.plans.selectedPlan;
    public readonly active = computed(() => this.plan()?.isActive === true && Boolean(this.plan()?.startDate));
    public readonly view = linkedSignal<PlanView>(() => {
        const plan = this.plan();
        return plan?.isActive === true || plan?.durationDays === 1 || plan?.days.length === 1 ? 'day' : 'week';
    });
    public readonly selected = linkedSignal({
        source: () => ({ plan: this.plan(), today: this.today() }),
        computation: ({ plan, today }, previous): number => {
            const prior = previous?.source.plan;
            if (plan === null) {
                return 1;
            }
            if (previous?.source.today === today && prior?.id === plan.id && prior.startDate === plan.startDate) {
                return Math.min(previous.value, plan.durationDays);
            }
            return currentNumber(plan, today);
        },
    });
    public readonly range = computed(() => {
        const plan = this.plan();
        return plan?.isActive === true && typeof plan.startDate === 'string'
            ? dateSpan(plan.startDate, plan.durationDays, this.language(), true)
            : '';
    });
    private readonly diaryResource = rxResource({
        params: () => this.plan(),
        stream: ({ params }) => {
            if (params?.isActive !== true || typeof params.startDate !== 'string' || params.startDate.length === 0) {
                return of([]);
            }
            const start = params.startDate;
            const end = shiftDay(start, params.durationDays - 1);
            return forkJoin({
                meals: params.days.some(day => day.meals.length > 0) ? this.diary.list(start, end) : of([]),
                products: params.days.some(day => (day.products?.length ?? 0) > 0) ? this.diary.listProducts(start, end) : of([]),
            }).pipe(map(({ meals, products }) => [...meals, ...products]));
        },
    });
    public readonly diaryError = computed(() => this.diaryResource.error() !== undefined);
    public readonly busy = this.diaryResource.isLoading;
    public readonly days = computed(() => {
        const plan = this.plan();
        const log = this.diaryResource.hasValue() ? this.diaryResource.value() : undefined;
        return plan !== null ? menuDays(plan, this.today(), this.language(), log ?? []) : [];
    });
    public readonly day = computed(() => this.days().find(d => d.number === this.selected()) ?? null);
    public readonly shortPlan = computed(() => this.days().length < DAYS_IN_WEEK);
    public readonly visibleDay = computed(() => (this.view() === 'day' ? this.day() : null));
    public readonly current = computed(() => this.days().find(d => d.today)?.number ?? null);
    public readonly first = computed(() => Math.floor((this.selected() - 1) / DAYS_IN_WEEK) * DAYS_IN_WEEK);
    public readonly visible = computed(() => this.days().slice(this.first(), this.first() + DAYS_IN_WEEK));
    public readonly last = computed(() => this.first() + this.visible().length);
    public readonly hasUnavailableMeals = computed(() => this.visible().some(day => day.hasUnavailableMeals));
    public readonly count = computed(() => this.visible().reduce((n, d) => n + d.count, 0));
    public readonly total = computed(() => this.visible().reduce((n, d) => n + d.meals.length + (d.products?.length ?? 0), 0));
    public readonly showProgress = computed(
        () => this.active() && !this.busy() && !this.diaryError() && !this.hasUnavailableMeals() && this.total() > 0,
    );
    public readonly status = computed(() => {
        const plan = this.plan();
        if (!this.active() || typeof plan?.startDate !== 'string') {
            return 'PREVIEW';
        }
        if (this.today() < plan.startDate) {
            return 'UPCOMING';
        }
        return this.today() > shiftDay(plan.startDate, plan.durationDays - 1) ? 'ENDED' : 'ACTIVE';
    });
    public pick(number: number): void {
        if (number < 1 || number > this.days().length) {
            return;
        }
        this.selected.set(number);
        this.view.set('day');
    }
    public flip(direction: number): void {
        this.selected.set(Math.min(this.days().length, Math.max(1, this.first() + 1 + direction * DAYS_IN_WEEK)));
    }
    public reloadDiary(): void {
        this.diaryResource.reload();
    }
}

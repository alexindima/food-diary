import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiIconComponent,
} from 'fd-ui-kit';

import { PageSkeletonComponent } from '../../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import type { ClientSummary, DietologistClientGoals } from '../../../../../shared/models/dietologist.data';
import { createClientValueFormatting } from '../../../lib/client-value-formatting';
import type { DietologistDashboardSnapshot } from '../../../lib/dietologist-dashboard.data';
import { diaryMeals } from '../client-dashboard-lib/client-diary-meals';
import { nearestRecordedDay, nutritionDays } from '../client-dashboard-lib/client-nutrition-days';
import { ClientDiaryDaysComponent } from './client-diary-days';
import { ClientDiaryMealListComponent } from './client-diary-meal-list';

@Component({
    selector: 'fd-client-dashboard-meals-card',
    imports: [
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        ClientDiaryDaysComponent,
        ClientDiaryMealListComponent,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiIconComponent,
        PageSkeletonComponent,
        SkeletonComponent,
        TranslatePipe,
    ],
    templateUrl: './client-dashboard-meals-card.html',
    styleUrl: './client-dashboard-meals-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientDashboardMealsCardComponent {
    private readonly translate = inject(TranslateService);
    private readonly locale = injectCurrentLanguage();

    protected readonly cardLoading = computed(() => fdUiCardLoading(this.loading(), this.snapshot() !== null));

    public readonly client = input.required<ClientSummary>();
    public readonly snapshot = input<DietologistDashboardSnapshot | null>(null);
    public readonly periodSnapshot = input<DietologistDashboardSnapshot | null>(null);
    public readonly goals = input<DietologistClientGoals | null>(null);
    public readonly dateFrom = input.required<string>();
    public readonly dateTo = input.required<string>();
    public readonly selectedDay = input.required<string>();
    public readonly selectedMealId = input<string | null>(null);
    public readonly returnLabel = input<string | null>(null);
    public readonly canRecommend = input(true);
    public readonly loading = input(false);
    public readonly loadingMore = input(false);
    public readonly moreError = input(false);
    public readonly choosePeriod = output();
    public readonly daySelected = output<string>();
    public readonly mealSelected = output<string>();
    public readonly recommend = output<string>();
    public readonly returnRequested = output();
    public readonly loadMore = output();

    protected readonly shared = computed(() => this.client().permissions.shareMeals);
    protected readonly days = computed(() =>
        nutritionDays(
            this.dateFrom(),
            this.dateTo(),
            this.client().permissions.shareStatistics ? (this.periodSnapshot()?.weeklyCalories ?? []) : [],
            this.locale(),
        ),
    );
    protected readonly dayLabel = computed(() => this.days().find(day => day.key === this.selectedDay())?.label ?? this.selectedDay());
    protected readonly nearest = computed(() => nearestRecordedDay(this.days(), this.selectedDay()));
    protected readonly meals = computed(() =>
        diaryMeals(this.client(), this.snapshot()?.meals.items ?? [], this.locale(), key => this.translate.instant(key)),
    );
    protected readonly hasMore = computed(() => this.meals().length < (this.snapshot()?.meals.total ?? 0));
    protected readonly count = computed(() => this.snapshot()?.meals.total ?? 0);
    protected readonly countKey = computed(
        () => `DIETOLOGIST.CLIENT_DASHBOARD.MEALS.COUNT_${new Intl.PluralRules(this.locale()).select(this.count()).toUpperCase()}`,
    );
    private readonly format = computed(() => createClientValueFormatting(this.locale(), this.translate.instant.bind(this.translate)));
    protected readonly calories = computed(() => {
        const snapshot = this.snapshot();
        return snapshot !== null && this.client().permissions.shareStatistics
            ? this.format().number(snapshot.statistics.totalCalories)
            : null;
    });
    private readonly dailyGoal = computed(() => this.days().find(day => day.key === this.selectedDay())?.point?.calorieGoal);
    protected readonly target = computed(() => {
        if (!this.client().permissions.shareGoals || this.calories() === null) {
            return null;
        }
        const daily = this.dailyGoal();
        if (daily !== undefined) {
            return daily === null ? null : this.format().number(daily);
        }
        const goal = this.snapshot()?.dailyGoal ?? this.goals()?.dailyCalorieTarget ?? 0;
        return goal > 0 ? this.format().number(goal) : null;
    });
}

import { ChangeDetectionStrategy, Component, computed, inject, input, model, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiCheckboxComponent,
    FdUiIconComponent,
} from 'fd-ui-kit';

import { PageSkeletonComponent } from '../../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import { CalendarDatePipe } from '../../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { MeasurementSystemService } from '../../../../../shared/measurements/measurement-system.service';
import type { ClientSummary, DietologistClientGoals } from '../../../../../shared/models/dietologist.data';
import { createClientValueFormatting } from '../../../lib/client-value-formatting';
import type { DietologistDashboardSnapshot } from '../../../lib/dietologist-dashboard.data';
import { compareNutrition } from '../client-dashboard-lib/client-nutrition-comparison';
import { nutritionDays, WEEK_LENGTH } from '../client-dashboard-lib/client-nutrition-days';
import { clientMeasures, clientNutrients } from '../client-dashboard-lib/client-nutrition-summary';
import { ClientNutritionPeriodComponent } from './client-nutrition-period';
import { ClientNutritionTrendComponent } from './client-nutrition-trend';

@Component({
    selector: 'fd-client-dashboard-summary-card',
    imports: [
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        CalendarDatePipe,
        TranslatePipe,
        FdUiCardComponent,
        FdUiCheckboxComponent,
        FdUiButtonComponent,
        FdUiIconComponent,
        ClientNutritionPeriodComponent,
        ClientNutritionTrendComponent,
        PageSkeletonComponent,
        SkeletonComponent,
    ],
    templateUrl: './client-dashboard-summary-card.html',
    styleUrl: './client-dashboard-summary-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientDashboardSummaryCardComponent {
    private readonly translate = inject(TranslateService);
    private readonly system = inject(MeasurementSystemService);
    protected readonly locale = injectCurrentLanguage();

    protected readonly cardLoading = computed(() => fdUiCardLoading(this.loading(), this.snapshot() !== null));

    public readonly client = input.required<ClientSummary>();
    public readonly snapshot = input<DietologistDashboardSnapshot | null>(null);
    public readonly goals = input<DietologistClientGoals | null>(null);
    public readonly dateFrom = input.required<string>();
    public readonly dateTo = input.required<string>();
    public readonly selectedDay = input('');
    public readonly loading = input(false);
    public readonly comparePrevious = model(false);
    public readonly choosePeriod = output();
    public readonly daySelected = output<string>();

    private readonly format = computed(() => createClientValueFormatting(this.locale(), key => this.translate.instant(key)));
    protected readonly access = computed(() => this.client().permissions);
    protected readonly comparable = computed(() => {
        const permissions = this.access();
        return (
            permissions.shareStatistics ||
            permissions.shareWeight ||
            permissions.shareWaist ||
            permissions.shareHydration ||
            permissions.shareFasting
        );
    });
    protected readonly periodVisible = computed(() => this.comparable() || this.access().shareMeals);
    private readonly sharedGoals = computed(() => (this.access().shareGoals ? this.goals() : null));
    protected readonly days = computed(() =>
        nutritionDays(
            this.dateFrom(),
            this.dateTo(),
            this.access().shareStatistics ? (this.snapshot()?.weeklyCalories ?? []) : [],
            this.locale(),
        ),
    );
    protected readonly day = computed(() => this.days().find(day => day.key === this.selectedDay())?.key ?? this.dateTo());
    protected readonly comparison = computed(() =>
        this.access().shareStatistics && this.comparePrevious()
            ? compareNutrition(this.days(), this.snapshot()?.comparison ?? null, this.locale(), this.format())
            : null,
    );
    protected readonly compareNutrients = computed(() => Boolean(this.comparison()?.previous.count));
    protected readonly titleKey = computed(() =>
        this.days().length === WEEK_LENGTH ? 'DIETOLOGIST_NUTRITION.WEEK' : 'DIETOLOGIST_NUTRITION.PERIOD',
    );
    protected readonly calorieGoal = computed(() => {
        const goal = this.sharedGoals()?.dailyCalorieTarget ?? (this.access().shareGoals ? this.snapshot()?.dailyGoal : null);
        return goal !== undefined && goal !== null && goal > 0 ? goal : null;
    });
    protected readonly goalLabel = computed(() => {
        const goal = this.calorieGoal();
        return goal === null ? null : this.format().number(goal, 'kcal');
    });
    protected readonly nutrients = computed(() =>
        clientNutrients(this.access().shareStatistics ? this.snapshot() : null, this.sharedGoals(), this.format(), {
            shareGoals: this.access().shareGoals,
            hasMeals: this.days().some(day => day.hasMeals === true),
            comparison: this.compareNutrients() ? this.snapshot()?.comparison : null,
            incomplete: this.comparison()?.incomplete === true,
        }),
    );
    protected readonly showExcess = computed(() => this.nutrients().some(metric => metric.excess > 0));
    protected readonly nutrientValueLabel = computed(() =>
        this.nutrients().some(metric => metric.target !== null)
            ? 'DIETOLOGIST_NUTRITION.COMPARE.VALUE_GOAL'
            : 'DIETOLOGIST_NUTRITION.COMPARE.VALUE',
    );
    protected readonly measures = computed(() =>
        this.comparePrevious() && (this.snapshot()?.comparison ?? null) !== null
            ? []
            : clientMeasures(this.snapshot(), this.access(), this.sharedGoals(), { system: this.system, format: this.format() }),
    );
}

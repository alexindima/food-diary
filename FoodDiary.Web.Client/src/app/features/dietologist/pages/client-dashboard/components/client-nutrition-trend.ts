import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { type FdUiBarChartCategory, FdUiButtonComponent, FdUiIconComponent, FdUiTrendChartComponent } from 'fd-ui-kit';

import { CalendarDatePipe } from '../../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { calorieAverage, type ClientNutritionComparison, recordedCalories } from '../client-dashboard-lib/client-nutrition-comparison';
import { type ClientNutritionDay, nutritionWeek, WEEK_LENGTH } from '../client-dashboard-lib/client-nutrition-days';
import { ClientNutritionAveragesComponent } from './client-nutrition-averages';
import { ClientNutritionWeekComponent } from './client-nutrition-week';

@Component({
    selector: 'fd-client-nutrition-trend',
    imports: [
        CalendarDatePipe,
        ClientNutritionAveragesComponent,
        ClientNutritionWeekComponent,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiTrendChartComponent,
        TranslatePipe,
    ],
    templateUrl: './client-nutrition-trend.html',
    styleUrl: './client-nutrition-trend.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientNutritionTrendComponent {
    private readonly translate = inject(TranslateService);
    protected readonly locale = injectCurrentLanguage();

    public readonly days = input.required<readonly ClientNutritionDay[]>();
    public readonly comparison = input<ClientNutritionComparison | null>(null);
    public readonly selectedDay = input.required<string>();
    public readonly goal = input<number | null>(null);
    public readonly shareGoals = input(false);
    public readonly canOpen = input(false);
    public readonly daySelected = output<string>();
    protected readonly formatter = computed(() => new Intl.NumberFormat(this.locale(), { maximumFractionDigits: 0 }));
    protected readonly active = linkedSignal(() => {
        const days = this.days();
        return days.find(day => day.key === this.selectedDay())?.key ?? days.at(-1)?.key ?? '';
    });
    protected readonly week = computed(() => nutritionWeek(this.days(), this.active()));
    protected readonly pageable = computed(() => this.days().length > WEEK_LENGTH);
    protected readonly dayFormat = computed(() => (this.comparison()?.includeYear === true ? 'd MMM y' : 'd MMM'));
    protected readonly average = computed(() => {
        const average = this.comparison()?.current ?? calorieAverage(this.days());
        return {
            ...average,
            value: average.value !== null ? this.formatter().format(average.value) : null,
        };
    });
    protected readonly comparisonValues = computed(() => {
        const comparison = this.comparison();
        return comparison !== null && comparison.previous.count > 0
            ? this.week().days.map(day => recordedCalories(comparison.byDay.get(day.key)))
            : null;
    });
    protected readonly readout = computed(() => {
        const comparison = this.comparison();
        const current = this.week().days.find(day => day.key === this.active());
        if (comparison === null || current === undefined) {
            return [];
        }
        const previous = comparison.byDay.get(current.key);
        const number = this.formatter();
        const unit = this.translate.instant('GENERAL.UNITS.KCAL');
        const missing = this.translate.instant('NUTRITION_TREND.NO_ENTRIES');
        return (previous !== undefined ? [current, previous] : [current]).map(day => {
            const calories = recordedCalories(day);
            return {
                key: day.key,
                value: calories === null ? missing : `${number.format(calories)} ${unit}`,
            };
        });
    });
    protected readonly targets = computed(() =>
        this.week().days.map(day => {
            const value = day.point?.calorieGoal;
            return value !== undefined && this.shareGoals() ? value : this.goal();
        }),
    );
    protected readonly steppedTargets = computed(() => {
        const targets = this.targets();
        return targets.some(value => value !== targets[0]) ? targets : null;
    });
    protected readonly activeGoal = computed(() => {
        const index = this.week().days.findIndex(day => day.key === this.active());
        return this.targets()[index] ?? null;
    });
    protected readonly target = computed(() => {
        const goal = this.activeGoal();
        return goal === null ? null : this.formatter().format(goal);
    });
    protected readonly categories = computed<readonly FdUiBarChartCategory[]>(() => {
        const number = this.formatter();
        const label = this.translate.instant('GENERAL.NUTRIENTS.CALORIES');
        const unit = this.translate.instant('GENERAL.UNITS.KCAL');
        const empty = this.translate.instant('NUTRITION_TREND.NO_ENTRIES');
        const comparison = this.comparison();
        const describe = (day: ClientNutritionDay): string => {
            const value = recordedCalories(day);
            const date = comparison?.includeYear === true ? `${day.label} ${day.key.split('-')[0]}` : day.label;
            return `${date}, ${value === null ? empty : `${number.format(value)} ${unit}`}`;
        };
        return this.week().days.map(day => {
            const value = recordedCalories(day);
            const previous = comparison?.byDay.get(day.key);
            return {
                label: `${day.weekday}\n${day.day}`,
                ariaLabel: previous !== undefined ? `${describe(day)}. ${describe(previous)}` : describe(day),
                highlighted: day.key === this.active(),
                values: value !== null ? [{ label, value, color: 'var(--fd-color-primary-600)' }] : [],
            };
        });
    });

    protected select(index: number): void {
        const day = this.week().days[index];
        if (day !== undefined) {
            this.active.set(day.key);
            if (this.canOpen() && this.comparison() === null) {
                this.daySelected.emit(day.key);
            }
        }
    }
}

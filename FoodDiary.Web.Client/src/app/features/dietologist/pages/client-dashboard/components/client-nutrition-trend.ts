import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { type FdUiBarChartCategory, FdUiButtonComponent, FdUiIconComponent, FdUiTrendChartComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { type ClientNutritionDay, nutritionWeek, WEEK_LENGTH } from '../client-dashboard-lib/client-nutrition-days';
import { ClientNutritionWeekComponent } from './client-nutrition-week';

@Component({
    selector: 'fd-client-nutrition-trend',
    imports: [ClientNutritionWeekComponent, FdUiButtonComponent, FdUiIconComponent, FdUiTrendChartComponent, TranslatePipe],
    templateUrl: './client-nutrition-trend.html',
    styleUrl: './client-nutrition-trend.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientNutritionTrendComponent {
    private readonly translate = inject(TranslateService);
    private readonly locale = injectCurrentLanguage();

    public readonly days = input.required<readonly ClientNutritionDay[]>();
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
    protected readonly average = computed(() => {
        const days = this.days().filter(day => day.hasMeals === true);
        const sum = days.reduce((total, day) => total + (day.point?.calories ?? 0), 0);
        return {
            value: days.length > 0 ? this.formatter().format(sum / days.length) : null,
            count: days.length,
            total: this.days().length,
        };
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
        return this.week().days.map(day => {
            const value = day.point?.calories ?? 0;
            const description = day.hasMeals === true ? `${number.format(value)} ${unit}` : empty;
            return {
                label: `${day.weekday}\n${day.day}`,
                ariaLabel: `${day.label}, ${description}`,
                highlighted: day.key === this.active(),
                values: day.hasMeals === true ? [{ label, value, color: 'var(--fd-color-primary-600)' }] : [],
            };
        });
    });

    protected select(index: number): void {
        const day = this.week().days[index];
        if (day !== undefined) {
            this.active.set(day.key);
            if (this.canOpen()) {
                this.daySelected.emit(day.key);
            }
        }
    }
}

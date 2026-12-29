import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiIconComponent, FdUiTrendChartComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { formatDateInputValue, parseLocalDateInputValue } from '../../../../shared/lib/local-date.utils';
import { addLocalDays, DAYS_PER_WEEK } from '../../lib/weekly-dates';
import type { WeeklyFoodDay, WeekSummary } from '../../models/weekly-check-in.data';

const MEALS = [
    ['breakfastCalories', 'BREAKFAST', 'var(--fd-color-nutrition-plot-carbs)'],
    ['lunchCalories', 'LUNCH', 'var(--fd-color-primary-500)'],
    ['dinnerCalories', 'DINNER', 'var(--fd-color-nutrition-plot-fiber)'],
    ['snackCalories', 'SNACK', 'var(--fd-color-nutrition-plot-fats)'],
    ['otherCalories', 'OTHER', 'var(--fd-color-nutrition-plot-proteins)'],
] as const;

@Component({
    selector: 'fd-weekly-days',
    imports: [
        FdUiCardComponent,
        FdUiTrendChartComponent,
        FdUiIconComponent,
        NgOptimizedImage,
        RouterLink,
        TranslatePipe,
        LocalizedNumberPipe,
    ],
    templateUrl: './weekly-days.html',
    styleUrl: './weekly-days.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeeklyDaysComponent {
    public readonly week = input.required<WeekSummary>();
    public readonly weekStart = input.required<Date>();
    public readonly today = input.required<Date>();
    private readonly days = computed(() => this.week().days ?? []);
    protected readonly diaryRange = computed(() => {
        const start = this.weekStart();
        const end = addLocalDays(start, DAYS_PER_WEEK - 1);
        return { dateFrom: formatDateInputValue(start), dateTo: formatDateInputValue(end > this.today() ? this.today() : end) };
    });
    protected readonly language = injectCurrentLanguage();
    protected readonly selected = linkedSignal<readonly WeeklyFoodDay[], number>({
        source: this.days,
        computation: (days, prev) => {
            if (prev?.source[0]?.date === days[0]?.date && typeof prev?.value === 'number' && days[prev.value] !== undefined) {
                return prev.value;
            }
            return days.reduce((last, day, index) => (day.mealCount > 0 ? index : last), 0);
        },
    });
    protected readonly categories = computed(() => {
        const fmt = new Intl.DateTimeFormat(this.language(), { weekday: 'short' });
        return this.days().map((day, i) => {
            const date = parseLocalDateInputValue(day.date);
            const caption = date === null ? '' : fmt.format(date);
            const label = caption.charAt(0).toUpperCase() + caption.slice(1);
            return {
                label,
                highlighted: i === this.selected(),
                values: [{ label, value: day.mealCount > 0 ? day.calories : null, color: 'var(--fd-color-primary-500)' }],
            };
        });
    });
    protected readonly detail = computed(() => {
        const day = this.days()[this.selected()];
        if (day === undefined) {
            return null;
        }
        const date = parseLocalDateInputValue(day.date);
        if (date === null) {
            return null;
        }
        const label = new Intl.DateTimeFormat(this.language(), { weekday: 'long', month: 'long', day: 'numeric' }).format(date);
        return {
            label: label.charAt(0).toUpperCase() + label.slice(1),
            emptyKey: date > this.today() ? 'WEEKLY_CHECK_IN.PAGE.FUTURE' : 'WEEKLY_CHECK_IN.PAGE.NO_DAY',
            calories: day.mealCount > 0 ? day.calories : null,
            items: MEALS.filter(([field]) => day[field] > 0).map(([field, key, color]) => ({
                key: `MEAL_TYPES.${key}`,
                value: day[field],
                color,
            })),
        };
    });
}

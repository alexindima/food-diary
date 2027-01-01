import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiCardContentDirective,
    type FdUiCardLoading,
    FdUiCardSkeletonDirective,
    type FdUiDateRangeValue,
} from 'fd-ui-kit';

import { PageSkeletonComponent } from '../../../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonCardComponent } from '../../../../../../components/shared/skeleton-card/skeleton-card';
import { injectCurrentLanguage } from '../../../../../../shared/i18n/inject-current-language';
import { resolveAppLocale } from '../../../../../../shared/lib/locale.constants';
import type { Meal } from '../../../../../../shared/models/meal.data';
import { diaryOpenPeriod } from '../../../../lib/list/diary-calendar';
import type { MealDateGroupView } from '../../meal-list-lib/meal-list.types';
import { MealListHistoryDayComponent } from './meal-list-history-day';

export type MealListEmptyState = 'empty' | 'no-results';

@Component({
    selector: 'fd-meal-list-history',
    imports: [
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        TranslatePipe,
        FdUiButtonComponent,
        NgOptimizedImage,
        FdUiCardComponent,
        PageSkeletonComponent,
        SkeletonCardComponent,
        MealListHistoryDayComponent,
    ],
    templateUrl: './meal-list-history.html',
    styleUrl: './meal-list-history.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealListHistoryComponent {
    private readonly language = injectCurrentLanguage();
    public readonly groups = input.required<readonly MealDateGroupView[]>();
    public readonly dateRange = input<FdUiDateRangeValue | null>(null);
    public readonly currentYear = input<number>();
    public readonly timeZoneId = input<string>();
    public readonly loading = input.required<FdUiCardLoading>();
    public readonly emptyState = input.required<MealListEmptyState | null>();
    public readonly onlyDateFilter = input(false);
    public readonly filtersReset = output();
    protected readonly emptyCopy = computed(() => {
        if (this.emptyState() === 'empty') {
            return { title: 'MEAL_LIST.EMPTY_TITLE', hint: 'MEAL_LIST.EMPTY_COPY', action: 'MEAL_LIST.ADD_FIRST_MEAL_BUTTON' };
        }
        return this.onlyDateFilter()
            ? { title: 'MEAL_LIST.NO_RESULTS_TITLE', hint: 'MEAL_LIST.NO_RESULTS_COPY', action: 'MEAL_LIST.SHOW_ALL_TIME' }
            : { title: 'MEAL_LIST.NO_MEALS_FOUND', hint: 'MEAL_LIST.NO_MATCHES_COPY', action: 'MEAL_LIST.RESET_FILTERS' };
    });
    public readonly favoriteLoadingIds = input.required<ReadonlySet<string>>();
    public readonly mealAdd = output();
    public readonly daySelected = output<Date>();
    public readonly dayAdd = output<Date>();
    public readonly dayRepeated = output<Date>();
    public readonly mealRepeated = output<Meal>();
    public readonly mealOpened = output<Meal>();
    public readonly mealFavoriteToggle = output<Meal>();
    protected readonly openPeriod = computed(() => diaryOpenPeriod(this.dateRange(), this.language(), this.currentYear(), 'long'));
    protected readonly period = computed(() => {
        const range = this.dateRange();
        if (range === null || range.start === null || range.end === null || !(range.start <= range.end)) {
            return null;
        }
        const { start, end } = range;
        return new Intl.DateTimeFormat(resolveAppLocale(this.language()), {
            day: 'numeric',
            month: 'long',
            year: start.getFullYear() === this.currentYear() && end.getFullYear() === this.currentYear() ? undefined : 'numeric',
        }).formatRange(start, end);
    });

    protected recover(): void {
        if (this.emptyState() === 'empty') {
            this.mealAdd.emit();
        } else {
            this.filtersReset.emit();
        }
    }
}

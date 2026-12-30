import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, type FdUiDateRangeValue, FdUiIconComponent } from 'fd-ui-kit';

import { PageSkeletonComponent } from '../../../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonCardComponent } from '../../../../../../components/shared/skeleton-card/skeleton-card';
import { injectCurrentLanguage } from '../../../../../../shared/i18n/inject-current-language';
import { resolveAppLocale } from '../../../../../../shared/lib/locale.constants';
import type { Meal } from '../../../../../../shared/models/meal.data';
import type { MealDateGroupView } from '../../meal-list-lib/meal-list.types';
import { MealListHistoryDayComponent } from './meal-list-history-day';

export type MealListEmptyState = 'empty' | 'no-results';

@Component({
    selector: 'fd-meal-list-history',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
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
    public readonly timeZoneId = input<string>();
    public readonly isLoading = input.required<boolean>();
    public readonly emptyState = input.required<MealListEmptyState | null>();
    public readonly favoriteLoadingIds = input.required<ReadonlySet<string>>();
    public readonly mealAdd = output();
    public readonly daySelected = output<Date>();
    public readonly dayAdd = output<Date>();
    public readonly mealRepeated = output<Meal>();
    public readonly mealOpened = output<Meal>();
    public readonly mealFavoriteToggle = output<Meal>();
    protected readonly period = computed(() => {
        const range = this.dateRange();
        if (range === null || range.start === null || range.end === null || !(range.start <= range.end)) {
            return null;
        }
        const { start, end } = range;
        return new Intl.DateTimeFormat(resolveAppLocale(this.language()), {
            day: 'numeric',
            month: 'long',
            year: start.getFullYear() === end.getFullYear() ? undefined : 'numeric',
        }).formatRange(start, end);
    });
}

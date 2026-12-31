import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { FdUiDateRangeValue } from 'fd-ui-kit';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';

import { ErrorStateComponent } from '../../../../../../components/shared/error-state/error-state';
import type { Meal } from '../../../../../../shared/models/meal.data';
import type { DiaryRepeatSuggestion } from '../../../../lib/list/diary-repeat-suggestion';
import type { MealDateGroupView } from '../../meal-list-lib/meal-list.types';
import { MealListDayComponent } from './meal-list-day';
import { type MealListEmptyState, MealListHistoryComponent } from './meal-list-history';

export type { MealListEmptyState } from './meal-list-history';

@Component({
    selector: 'fd-meal-list-content',
    imports: [FdUiPaginationComponent, ErrorStateComponent, MealListDayComponent, MealListHistoryComponent],
    templateUrl: './meal-list-content.html',
    styleUrl: './meal-list-content.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealListContentComponent {
    public readonly history = input(true);
    public readonly dateRange = input<FdUiDateRangeValue | null>(null);
    public readonly currentYear = input<number>();
    public readonly timeZoneId = input<string>();
    public readonly entries = input<readonly Meal[]>([]);
    public readonly descending = input(false);
    public readonly mealRepeated = output<Meal>();
    public readonly daySelected = output<Date>();
    public readonly mealTypeAdd = output<string>();
    public readonly dayAdd = output<Date>();
    public readonly dayRepeated = output<Date | undefined>();
    public readonly repeatSuggestion = input<DiaryRepeatSuggestion>();
    public readonly sortToggle = output();
    protected readonly allGroups = computed(() => [...this.plannedGroups(), ...this.groups()]);
    public readonly errorKey = input.required<string | null>();
    public readonly isLoading = input.required<boolean>();
    public readonly emptyState = input.required<MealListEmptyState | null>();
    public readonly onlyDateFilter = input(false);
    public readonly filtersReset = output();
    public readonly plannedGroups = input.required<readonly MealDateGroupView[]>();
    public readonly isPlannedOpen = input.required<boolean>();
    public readonly groups = input.required<readonly MealDateGroupView[]>();
    public readonly totalPages = input.required<number>();
    public readonly totalItems = input.required<number>();
    public readonly currentPageIndex = input.required<number>();
    public readonly favoriteLoadingIds = input.required<ReadonlySet<string>>();

    public readonly retry = output();
    public readonly mealAdd = output();
    public readonly plannedToggle = output();
    public readonly mealOpened = output<Meal>();
    public readonly mealFavoriteToggle = output<Meal>();
    public readonly pageIndexChange = output<number>();
}

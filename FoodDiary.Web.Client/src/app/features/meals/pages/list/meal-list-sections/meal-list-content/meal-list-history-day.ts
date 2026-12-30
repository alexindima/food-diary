import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';

import type { Meal } from '../../../../../../shared/models/meal.data';
import type { MealDateGroupView } from '../../meal-list-lib/meal-list.types';
import { MealDayMacrosComponent } from '../meal-day-macros';
import { MealListRowsComponent } from './meal-list-rows';

@Component({
    selector: 'fd-meal-list-history-day',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent, FdUiCardComponent, MealDayMacrosComponent, MealListRowsComponent],
    templateUrl: './meal-list-history-day.html',
    styleUrl: './meal-list-history-day.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealListHistoryDayComponent {
    public readonly group = input.required<MealDateGroupView>();
    public readonly timeZoneId = input<string>();
    public readonly favoriteLoadingIds = input.required<ReadonlySet<string>>();
    public readonly daySelected = output<Date>();
    public readonly dayAdd = output<Date>();
    public readonly dayRepeated = output<Date>();
    public readonly mealRepeated = output<Meal>();
    public readonly mealOpened = output<Meal>();
    public readonly mealFavoriteToggle = output<Meal>();
    protected readonly expanded = signal(true);
    protected readonly matches = computed(() => {
        const { items, summary } = this.group();
        return summary !== undefined && summary.mealCount > items.length ? { count: items.length, total: summary.mealCount } : null;
    });
}

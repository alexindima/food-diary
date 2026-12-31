import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit';

import { MealCardComponent } from '../../../../../../components/shared/meal-card/meal-card';
import type { Meal } from '../../../../../../shared/models/meal.data';
import { DiaryTasksFacade } from '../../../../lib/list/diary-tasks.facade';

@Component({
    selector: 'fd-meal-list-rows',
    imports: [TranslatePipe, MealCardComponent, FdUiIconComponent],
    templateUrl: './meal-list-rows.html',
    styleUrl: './meal-list-rows.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealListRowsComponent {
    private readonly tasks = inject(DiaryTasksFacade, { optional: true });
    public readonly entries = input.required<readonly Meal[]>();
    public readonly history = input(false);
    public readonly timeZoneId = input<string>();
    public readonly favoriteLoadingIds = input.required<ReadonlySet<string>>();

    public readonly mealRepeated = output<Meal>();
    public readonly mealOpened = output<Meal>();
    public readonly mealFavoriteToggle = output<Meal>();
    protected readonly rows = computed(() => {
        const loading = this.favoriteLoadingIds();
        const linked = this.history() ? undefined : this.tasks?.linkedMeals();
        return this.entries().map(meal => ({ meal, favoriteLoading: loading.has(meal.id), linked: linked?.has(meal.id) }));
    });
}

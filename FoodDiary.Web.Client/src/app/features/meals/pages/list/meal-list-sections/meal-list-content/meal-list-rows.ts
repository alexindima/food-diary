import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { MealCardComponent } from '../../../../../../components/shared/meal-card/meal-card';
import type { Meal } from '../../../../../../shared/models/meal.data';

@Component({
    selector: 'fd-meal-list-rows',
    imports: [TranslatePipe, MealCardComponent],
    templateUrl: './meal-list-rows.html',
    styleUrl: './meal-list-rows.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealListRowsComponent {
    public readonly entries = input.required<readonly Meal[]>();
    public readonly history = input(false);
    public readonly timeZoneId = input<string>();
    public readonly favoriteLoadingIds = input.required<ReadonlySet<string>>();

    public readonly mealRepeated = output<Meal>();
    public readonly mealOpened = output<Meal>();
    public readonly mealFavoriteToggle = output<Meal>();
    protected readonly rows = computed(() => {
        const loading = this.favoriteLoadingIds();
        return this.entries().map(meal => ({ meal, favoriteLoading: loading.has(meal.id) }));
    });
}

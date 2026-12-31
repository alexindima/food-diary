import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiHintDirective } from 'fd-ui-kit';

import { PageSkeletonComponent } from '../../../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../../../components/shared/skeleton/skeleton';
import type { Meal } from '../../../../../../shared/models/meal.data';
import { MealListRowsComponent } from './meal-list-rows';

@Component({
    selector: 'fd-meal-list-day',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiHintDirective,
        NgOptimizedImage,
        PageSkeletonComponent,
        SkeletonComponent,
        MealListRowsComponent,
    ],
    templateUrl: './meal-list-day.html',
    styleUrl: './meal-list-day.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealListDayComponent {
    public readonly entries = input.required<readonly Meal[]>();
    public readonly timeZoneId = input<string>();
    public readonly descending = input.required<boolean>();
    public readonly isLoading = input.required<boolean>();
    public readonly favoriteLoadingIds = input.required<ReadonlySet<string>>();
    public readonly mealTypeAdd = output<string>();
    public readonly sortToggle = output();
    public readonly dayRepeated = output();
    public readonly isToday = input(false);
    public readonly mealRepeated = output<Meal>();
    public readonly mealOpened = output<Meal>();
    public readonly mealFavoriteToggle = output<Meal>();
    protected readonly types = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'];
}

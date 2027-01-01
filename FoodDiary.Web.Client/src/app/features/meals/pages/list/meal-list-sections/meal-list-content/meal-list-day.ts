import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiCardContentDirective,
    type FdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiHintDirective,
} from 'fd-ui-kit';

import { PageSkeletonComponent } from '../../../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../../../components/shared/skeleton/skeleton';
import { CalendarDatePipe } from '../../../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../../../shared/i18n/inject-current-language';
import { APP_LANGUAGE_RU } from '../../../../../../shared/lib/locale.constants';
import type { Meal } from '../../../../../../shared/models/meal.data';
import type { DiaryRepeatSuggestion } from '../../../../lib/list/diary-repeat-suggestion';
import { MealListRowsComponent } from './meal-list-rows';

@Component({
    selector: 'fd-meal-list-day',
    imports: [
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        TranslatePipe,
        CalendarDatePipe,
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
    public readonly loading = input.required<FdUiCardLoading>();
    public readonly favoriteLoadingIds = input.required<ReadonlySet<string>>();
    public readonly mealTypeAdd = output<string>();
    public readonly sortToggle = output();
    public readonly dayRepeated = output();
    public readonly repeatSuggestion = input<DiaryRepeatSuggestion>();
    protected readonly language = injectCurrentLanguage();
    protected readonly datePattern = computed(() => {
        const short = this.language() === APP_LANGUAGE_RU ? 'd MMM' : 'MMM d';
        return this.repeatSuggestion()?.includeYear === true ? 'mediumDate' : short;
    });
    public readonly mealRepeated = output<Meal>();
    public readonly mealOpened = output<Meal>();
    public readonly mealFavoriteToggle = output<Meal>();
    protected readonly types = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'];
}

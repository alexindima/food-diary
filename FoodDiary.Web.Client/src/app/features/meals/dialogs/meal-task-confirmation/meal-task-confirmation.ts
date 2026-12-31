import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    FD_UI_DIALOG_DATA,
    FdUiButtonComponent,
    FdUiDialogFooterDirective,
    FdUiDialogRef,
    FdUiDialogShellComponent,
    FdUiIconComponent,
} from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { diaryMealPlate } from '../../../../shared/lib/meal-image.util';
import { normalizeMealType } from '../../../../shared/lib/meal-type.util';
import type { ClientTask } from '../../../../shared/models/dietologist.data';
import type { Meal } from '../../../../shared/models/meal.data';
import { profileInputFields } from '../../../../shared/platform/profile-instant';
import { buildMealItemPreview } from '../../components/detail/meal-detail-lib/meal-detail.mapper';
import { hasMealPhoto } from '../../lib/meal-task';

export type MealTaskConfirmationData = { task: ClientTask; meal: Meal; existing: boolean; zone: string };

@Component({
    selector: 'fd-meal-task-confirmation',
    imports: [
        TranslatePipe,
        LocalizedNumberPipe,
        FdUiDialogShellComponent,
        FdUiDialogFooterDirective,
        FdUiIconComponent,
        FdUiButtonComponent,
    ],
    templateUrl: './meal-task-confirmation.html',
    styleUrl: './meal-task-confirmation.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealTaskConfirmationComponent {
    private readonly data = inject<MealTaskConfirmationData>(FD_UI_DIALOG_DATA);
    private readonly translate = inject(TranslateService);
    protected readonly ref = inject(FdUiDialogRef<MealTaskConfirmationComponent, boolean>);
    protected readonly language = injectCurrentLanguage();
    protected readonly titleKey = this.data.existing ? 'MEAL_TASK_CONFIRM.EXISTING' : 'MEAL_TASK_CONFIRM.SAVED';
    protected readonly task = this.data.task;
    private readonly meal = this.data.meal;
    protected readonly typeKey = `MEAL_TYPES.${normalizeMealType(this.meal.mealType) ?? 'OTHER'}`;
    protected readonly time = profileInputFields(new Date(this.meal.date), this.data.zone).time;
    protected readonly placeholder = diaryMealPlate(this.meal.mealType);
    protected readonly image = signal(this.meal.imageUrl?.trim() ?? this.placeholder);
    protected readonly photo = hasMealPhoto(this.meal);
    protected readonly calories = this.meal.unknownNutrients?.includes('caloriesPerBase') === true ? null : this.meal.totalCalories;
    protected readonly items = computed(() =>
        buildMealItemPreview(this.meal, key => this.translate.instant(key), this.language())
            .map(item => item.name)
            .join(', '),
    );
}

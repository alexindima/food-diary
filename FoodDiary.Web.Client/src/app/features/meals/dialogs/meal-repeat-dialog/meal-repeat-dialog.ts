import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    FD_UI_DIALOG_DATA,
    FdUiButtonComponent,
    FdUiDateInputComponent,
    FdUiDialogComponent,
    FdUiDialogFooterDirective,
    FdUiDialogHeaderDirective,
    FdUiFormDirective,
    FdUiSelectComponent,
    FdUiTimeInputComponent,
} from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { normalizeMealType } from '../../../../shared/lib/meal-type.util';
import type { MealDetailData } from '../../components/detail/meal-detail-lib/meal-detail.types';
import { buildMealTypeSelectOptions } from '../../components/manage/meal-manage-lib/meal-manage-options.mapper';
import { MealDetailFacade } from '../../lib/detail/meal-detail.facade';
import { MealRepeatFacade } from '../../lib/detail/meal-repeat.facade';
import { mealPreviewImage } from '../../lib/repeat-day/meal-repeat-day.preview';
import { MealRepeatItemsComponent } from './meal-repeat-items';
import { MealRepeatTotalsComponent } from './meal-repeat-totals';

@Component({
    selector: 'fd-meal-repeat-dialog',
    imports: [
        FormField,
        FdUiFormDirective,
        FdUiDialogComponent,
        FdUiDialogHeaderDirective,
        FdUiDialogFooterDirective,
        FdUiDateInputComponent,
        FdUiTimeInputComponent,
        FdUiSelectComponent,
        FdUiButtonComponent,
        TranslatePipe,
        LocalizedNumberPipe,
        MealRepeatItemsComponent,
        MealRepeatTotalsComponent,
    ],
    templateUrl: './meal-repeat-dialog.html',
    styleUrl: './meal-repeat-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealRepeatDialogComponent {
    private readonly translate = inject(TranslateService);
    private readonly details = inject(MealDetailFacade);
    protected readonly meal = inject<MealDetailData>(FD_UI_DIALOG_DATA);
    protected readonly vm = inject(MealRepeatFacade);
    public readonly back = output();
    protected readonly language = injectCurrentLanguage();
    protected readonly mealTypes = computed(() => {
        this.language();
        return buildMealTypeSelectOptions(this.translate);
    });
    protected readonly picture = mealPreviewImage(this.meal);
    protected readonly image = signal(this.picture.imageUrl);
    protected readonly title = computed(() =>
        this.vm.rows().length === 1
            ? this.vm.rows()[0]?.name
            : this.translate.instant(`MEAL_TYPES.${normalizeMealType(this.meal.mealType) ?? 'OTHER'}`),
    );
    protected readonly calories = this.meal.unknownNutrients?.includes('caloriesPerBase') === true ? null : this.meal.totalCalories;
    protected readonly notice = computed(() => {
        const match = this.vm.match();
        if (match === 'duplicate') {
            return 'MEAL_REPEAT.DUPLICATE';
        }
        return match === 'occupied' ? 'MEAL_REPEAT.OCCUPIED' : null;
    });
    protected close(): void {
        if (!this.vm.saving()) {
            this.details.close(this.meal);
        }
    }
}

import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA, FdUiButtonComponent, FdUiDialogRef, FdUiDialogShellComponent, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import type { ClientTask } from '../../../../../shared/models/dietologist.data';
import type { Meal } from '../../../../../shared/models/meal.data';
import { profileInputFields } from '../../../../../shared/platform/profile-instant';
import { buildMealItemPreview } from '../../../components/detail/meal-detail-lib/meal-detail.mapper';
import { hasMealPhoto } from '../../../lib/meal-task';

export type DiaryTaskPickerData = { task: ClientTask; zone: string; choices: readonly Meal[] };

@Component({
    selector: 'fd-diary-task-picker',
    imports: [TranslatePipe, FdUiDialogShellComponent, FdUiButtonComponent, FdUiIconComponent, LocalizedNumberPipe],
    templateUrl: './diary-task-picker.html',
    styleUrl: './diary-task-picker.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiaryTaskPickerComponent {
    protected readonly ref = inject(FdUiDialogRef<DiaryTaskPickerComponent, Meal>);
    protected readonly data = inject<DiaryTaskPickerData>(FD_UI_DIALOG_DATA);
    private readonly translate = inject(TranslateService);
    protected readonly language = injectCurrentLanguage();
    protected readonly choices = computed(() =>
        this.data.choices.map(meal => ({
            meal,
            time: profileInputFields(new Date(meal.date), this.data.zone).time,
            items: buildMealItemPreview(meal, key => this.translate.instant(key), this.language())
                .map(item => item.name)
                .join(', '),
            photo: hasMealPhoto(meal),
            missing: this.data.task.requiresPhoto === true && !hasMealPhoto(meal),
            partial: meal.unknownNutrients?.includes('caloriesPerBase') === true,
        })),
    );
}

import { ChangeDetectionStrategy, Component, input, viewChild } from '@angular/core';

import { canLeaveEditor, type UnsavedEditor } from '../../../../../shared/forms/unsaved-editor';
import type { ClientTask } from '../../../../../shared/models/dietologist.data';
import type { Meal } from '../../../../../shared/models/meal.data';
import { MealManageFormComponent } from '../../../components/manage/meal-manage-form';

@Component({
    selector: 'fd-meal-edit',
    imports: [MealManageFormComponent],
    templateUrl: './meal-edit.html',
    styleUrl: './meal-edit.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealEditComponent implements UnsavedEditor {
    private readonly editor = viewChild(MealManageFormComponent);
    public readonly meal = input<Meal | null>(null);
    public readonly diaryTask = input<ClientTask | null>(null);

    // eslint-disable-next-line local/prefer-protected-template-members -- Public editor departure contract used by the router and parent view queries.
    public async canLeaveAsync(): Promise<boolean> {
        return canLeaveEditor(this.editor());
    }
}

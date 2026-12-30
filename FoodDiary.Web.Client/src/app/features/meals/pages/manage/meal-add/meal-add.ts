import { ChangeDetectionStrategy, Component, computed, inject, input, viewChild } from '@angular/core';
import { Router } from '@angular/router';

import { canLeaveEditor, type UnsavedEditor } from '../../../../../shared/forms/unsaved-editor';
import { normalizeMealType } from '../../../../../shared/lib/meal-type.util';
import { getStringProperty } from '../../../../../shared/lib/unknown-value.utils';
import { MealManageFormComponent } from '../../../components/manage/meal-manage-form';
import { singleMealDiaryDay } from '../../../lib/list/meal-list-query';

function firstQueryValue(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value[0] : value;
}

@Component({
    selector: 'fd-meal-add',
    imports: [MealManageFormComponent],
    templateUrl: './meal-add.html',
    styleUrl: './meal-add.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealAddComponent implements UnsavedEditor {
    private readonly navigationMealType = getStringProperty(inject(Router).currentNavigation()?.extras.state, 'mealType');

    private readonly editor = viewChild(MealManageFormComponent);

    public readonly manual = input(false, {
        transform: (value: string | string[] | undefined) => firstQueryValue(value) === '1',
    });
    public readonly mealType = input(undefined, { transform: firstQueryValue });
    public readonly dateFrom = input(undefined, { transform: firstQueryValue });
    public readonly dateTo = input(undefined, { transform: firstQueryValue });
    protected readonly initialDate = computed(() => singleMealDiaryDay(this.dateFrom(), this.dateTo()));
    protected readonly initialMealType = computed(() => normalizeMealType(this.navigationMealType ?? this.mealType()));

    // eslint-disable-next-line local/prefer-protected-template-members -- Public editor departure contract used by the router and parent view queries.
    public async canLeaveAsync(): Promise<boolean> {
        return canLeaveEditor(this.editor());
    }
}

import { ChangeDetectionStrategy, Component, computed, inject, input, viewChild } from '@angular/core';
import { Router } from '@angular/router';

import { canLeaveEditor, type UnsavedEditor } from '../../../../../shared/forms/unsaved-editor';
import { normalizeMealType } from '../../../../../shared/lib/meal-type.util';
import { getStringProperty } from '../../../../../shared/lib/unknown-value.utils';
import type { ClientTask } from '../../../../../shared/models/dietologist.data';
import { calendarDate } from '../../../../../shared/models/semantics/date-value';
import { profileInputFields } from '../../../../../shared/platform/profile-instant';
import { MealManageFormComponent } from '../../../components/manage/meal-manage-form';
import { singleMealDiaryDay } from '../../../lib/list/meal-list-query';
import { injectMealProfileZone } from '../../../lib/meal-date-input.utils';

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
    private readonly router = inject(Router);
    private readonly navigationMealType = computed(() =>
        getStringProperty(this.router.lastSuccessfulNavigation()?.extras.state, 'mealType'),
    );

    private readonly zone = injectMealProfileZone();
    private readonly editor = viewChild(MealManageFormComponent);

    public readonly manual = input(false, {
        transform: (value: string | string[] | undefined) => firstQueryValue(value) === '1',
    });
    public readonly mealType = input(undefined, { transform: firstQueryValue });
    public readonly diaryTask = input<ClientTask | null>(null);
    public readonly draftId = input<number>();
    public readonly dateFrom = input(undefined, { transform: firstQueryValue });
    public readonly dateTo = input(undefined, { transform: firstQueryValue });
    public readonly mealAt = input(undefined, { transform: firstQueryValue });
    protected readonly initialDate = computed(() => {
        const day = this.diaryTask()?.mealDate;
        return day !== undefined && day !== null ? calendarDate(day) : singleMealDiaryDay(this.dateFrom(), this.dateTo());
    });
    protected readonly initialInstant = computed(() => {
        const value = this.mealAt();
        if (value === undefined || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/.test(value)) {
            return null;
        }
        const instant = new Date(value);
        return Number.isFinite(instant.getTime()) &&
            instant.toISOString() === value &&
            profileInputFields(instant, this.zone()).date === this.initialDate()
            ? instant
            : null;
    });
    protected readonly initialMealType = computed(() =>
        normalizeMealType(this.diaryTask()?.mealType ?? this.navigationMealType() ?? this.mealType()),
    );

    // eslint-disable-next-line local/prefer-protected-template-members -- Public editor departure contract used by the router and parent view queries.
    public async canLeaveAsync(): Promise<boolean> {
        return canLeaveEditor(this.editor());
    }
}

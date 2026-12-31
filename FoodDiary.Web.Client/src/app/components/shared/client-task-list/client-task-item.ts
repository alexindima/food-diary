import { UpperCasePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../shared/i18n/user-date-time.pipe';
import { parseLocalDateInputValue } from '../../../shared/lib/local-date.utils';
import type { ClientTask } from '../../../shared/models/dietologist.data';

export type ClientTaskMode = 'client' | 'dietologist';

@Component({
    selector: 'fd-client-task-item',
    imports: [TranslatePipe, FdUiButtonComponent, UpperCasePipe, UserDateTimePipe],
    templateUrl: './client-task-item.html',
    styleUrl: './client-task-item.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientTaskItemComponent {
    public readonly task = input.required<ClientTask>();
    public readonly mode = input.required<ClientTaskMode>();
    public readonly pending = input.required<boolean>();
    public readonly actionRequested = output();
    public readonly mealRequested = output();
    protected readonly dueDate = computed(() => parseLocalDateInputValue(this.task().mealDate) ?? this.task().dueAtUtc);
    protected readonly showMeal = computed(() => {
        const task = this.task();
        return (
            this.mode() === 'dietologist' &&
            task.status === 'Completed' &&
            task.canViewMeals === true &&
            task.linkedMealId !== null &&
            task.linkedMealId !== undefined &&
            Boolean(task.mealDate)
        );
    });
    protected readonly locale = injectCurrentLanguage();
    protected readonly action = computed(() => {
        const status = this.task().status;
        if (status === 'Cancelled') {
            return null;
        }
        if (this.mode() === 'dietologist') {
            return { label: 'CLIENT_TASKS.CANCEL', variant: 'danger', fill: 'outline' } as const;
        }
        return status === 'Open'
            ? ({ label: 'CLIENT_TASKS.COMPLETE', variant: 'primary', fill: 'solid' } as const)
            : ({ label: 'CLIENT_TASKS.REOPEN', variant: 'secondary', fill: 'outline' } as const);
    });
}

import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import { CalendarDatePipe } from '../../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import type { ClientTask } from '../../../../../shared/models/dietologist.data';

const TASK_ICONS = { Completed: 'check_circle_outline', Cancelled: 'block', Open: 'schedule' } as const;

function taskStatusLabel(task: ClientTask): string {
    if (task.status === 'Completed') {
        return 'CLIENT_CARD.DONE';
    }
    if (task.status === 'Cancelled') {
        return 'CLIENT_CARD.CANCELLED';
    }
    if (task.isOverdue) {
        return 'CLIENT_TASKS.OVERDUE';
    }
    return task.dueDate === null || task.dueDate === undefined ? 'CLIENT_CARD.OPEN' : 'CLIENT_TASKS.DUE';
}

@Component({
    selector: 'fd-client-task-rows',
    imports: [CalendarDatePipe, FdUiButtonComponent, FdUiIconComponent, SkeletonComponent, TranslatePipe],
    templateUrl: './client-task-rows.html',
    styleUrls: ['../client-dashboard-sections.scss', './client-task-rows.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientTaskRowsComponent {
    public readonly tasks = input.required<readonly ClientTask[]>();
    public readonly busy = input.required<boolean>();
    public readonly selectedTask = input<ClientTask | null>(null);
    public readonly taskSelected = output<ClientTask>();
    public readonly assignRequested = output();
    protected readonly locale = injectCurrentLanguage();
    protected readonly rows = computed(() =>
        this.tasks().map(task => ({
            task,
            icon: TASK_ICONS[task.status],
            label: taskStatusLabel(task),
            date: task.status === 'Open' ? task.dueDate : task.statusChangedDate,
        })),
    );
}

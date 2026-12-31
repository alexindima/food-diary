import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../../shared/i18n/user-date-time.pipe';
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
    return task.dueAtUtc === null ? 'CLIENT_CARD.OPEN' : 'CLIENT_TASKS.DUE';
}

@Component({
    selector: 'fd-client-task-rows',
    imports: [FdUiIconComponent, SkeletonComponent, TranslatePipe, UserDateTimePipe],
    templateUrl: './client-task-rows.html',
    styleUrl: '../client-dashboard-sections.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientTaskRowsComponent {
    public readonly tasks = input.required<readonly ClientTask[]>();
    public readonly busy = input.required<boolean>();
    public readonly selectedTask = input<ClientTask | null>(null);
    public readonly taskSelected = output<ClientTask>();
    protected readonly locale = injectCurrentLanguage();
    protected readonly rows = computed(() =>
        this.tasks().map(task => ({
            task,
            icon: TASK_ICONS[task.status],
            label: taskStatusLabel(task),
            date: task.status === 'Open' ? task.dueAtUtc : task.statusChangedAtUtc,
        })),
    );
}

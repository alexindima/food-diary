import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import type { ClientTask } from '../../../../shared/models/dietologist.data';
import { doctorName } from '../../lib/recommendation-view';
import { RecommendationsPlanFacade } from '../../lib/recommendations-plan.facade';
import { TaskDeadlineComponent } from '../task-deadline/task-deadline';

@Component({
    selector: 'fd-task-rows',
    imports: [TranslatePipe, TaskDeadlineComponent, FdUiIconComponent, FdUiButtonComponent, SkeletonComponent],
    templateUrl: './task-rows.html',
    styleUrl: './task-rows.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[hidden]': 'linked() && !pages().busy() && !pages().failed() && !rows().length' },
})
export class TaskRowsComponent {
    protected readonly plan = inject(RecommendationsPlanFacade);
    public readonly scheduled = input<readonly ClientTask[]>();
    public readonly linked = input(false);
    protected readonly pages = computed(() => (this.linked() ? this.plan.linked : this.plan.tasks));
    protected readonly emptyArchive = computed(
        () => !this.linked() && this.plan.archived() && this.rows().length === 0 && !this.pages().failed() && !this.pages().busy(),
    );
    protected readonly rows = computed(() =>
        (this.scheduled() ?? this.pages().rows()).map(task => ({
            task,
            done: task.status === 'Completed',
            inDiary:
                task.canChangeStatus === true &&
                !this.plan.archived() &&
                task.status === 'Open' &&
                Boolean(task.mealDate) &&
                Boolean(task.mealType),
            doctor: doctorName(task),
        })),
    );
}

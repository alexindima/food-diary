import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

import { CalendarDatePipe } from '../../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../../shared/i18n/user-date-time.pipe';
import type { ClientTask } from '../../../../../shared/models/dietologist.data';
import { calendarDate } from '../../../../../shared/models/semantics/date-value';
import type { RecommendationId } from '../../../../../shared/models/semantics/entity-id';
import { ClientTaskRowsComponent } from './client-task-rows';

@Component({
    selector: 'fd-client-task-list',
    imports: [CalendarDatePipe, ClientTaskRowsComponent, FdUiButtonComponent, FdUiCardComponent, TranslatePipe, UserDateTimePipe],
    templateUrl: './client-task-list.html',
    styleUrl: '../client-dashboard-sections.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientTaskListComponent {
    public readonly tasks = input.required<readonly ClientTask[]>();
    public readonly selectedTask = input.required<ClientTask | null>();
    public readonly busy = input.required<boolean>();
    public readonly hasMore = input.required<boolean>();
    public readonly shareMeals = input.required<boolean>();
    public readonly changingTaskIds = input.required<ReadonlySet<string>>();
    public readonly loadMore = output();
    public readonly taskSelected = output<ClientTask>();
    public readonly backRequested = output();
    public readonly mealSelected = output<ClientTask>();
    public readonly discussionSelected = output<RecommendationId>();
    public readonly cancelRequested = output<ClientTask>();
    protected readonly locale = injectCurrentLanguage();
    protected readonly changing = computed(() => {
        const task = this.selectedTask();
        return task !== null && this.changingTaskIds().has(task.id);
    });
    protected readonly mealDate = computed(() => {
        const day = this.selectedTask()?.mealDate;
        return day === undefined || day === null ? null : calendarDate(day);
    });
}

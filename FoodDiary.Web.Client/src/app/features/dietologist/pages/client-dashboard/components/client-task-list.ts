import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent, FdUiStatusBadgeComponent } from 'fd-ui-kit';

import { CalendarDatePipe } from '../../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { normalizeMealType } from '../../../../../shared/lib/meal-type.util';
import type { ClientTask, DietologistRecommendation } from '../../../../../shared/models/dietologist.data';
import { calendarDate } from '../../../../../shared/models/semantics/date-value';
import type { RecommendationId } from '../../../../../shared/models/semantics/entity-id';
import { ClientTaskRowsComponent } from './client-task-rows';

@Component({
    selector: 'fd-client-task-list',
    imports: [
        CalendarDatePipe,
        ClientTaskRowsComponent,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiIconComponent,
        FdUiStatusBadgeComponent,
        TranslatePipe,
    ],
    templateUrl: './client-task-list.html',
    styleUrls: ['../client-dashboard-sections.scss', './client-task-list.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientTaskListComponent {
    public readonly tasks = input.required<readonly ClientTask[]>();
    public readonly selectedTask = input.required<ClientTask | null>();
    public readonly recommendations = input<readonly DietologistRecommendation[]>([]);
    public readonly busy = input.required<boolean>();
    public readonly hasMore = input.required<boolean>();
    public readonly shareMeals = input.required<boolean>();
    public readonly changingTaskIds = input.required<ReadonlySet<string>>();
    public readonly loadMore = output();
    public readonly assignRequested = output();
    public readonly taskSelected = output<ClientTask>();
    public readonly backRequested = output();
    public readonly mealSelected = output<ClientTask>();
    public readonly discussionSelected = output<RecommendationId>();
    public readonly cancelRequested = output<ClientTask>();
    protected readonly locale = injectCurrentLanguage();
    protected readonly taskStatus = computed(() => {
        const task = this.selectedTask();
        if (task?.status === 'Open' && task.isOverdue) {
            return { label: 'CLIENT_TASKS.OVERDUE', tone: 'danger' } as const;
        }
        const status = task?.status ?? 'Open';
        return { label: `CLIENT_CARD.STATE_${status}`, tone: status === 'Completed' ? 'success' : 'muted' } as const;
    });
    protected readonly linkedAdvice = computed(() => {
        const id = this.selectedTask()?.recommendationId;
        return this.recommendations().find(advice => advice.id === id)?.text ?? null;
    });
    protected readonly mealLabel = computed(() => {
        const meal = normalizeMealType(this.selectedTask()?.mealType);
        return meal === null ? 'CLIENT_TASKS.MEAL' : `MEAL_TYPES.${meal}`;
    });
    protected readonly canOpenMeal = computed(() => {
        const task = this.selectedTask();
        return this.shareMeals() && task?.canViewMeals === true && Boolean(task.linkedMealId);
    });
    protected readonly canCancel = computed(() => {
        const task = this.selectedTask();
        return task?.status === 'Open' && task.canChangeStatus !== false;
    });
    protected readonly changing = computed(() => {
        const task = this.selectedTask();
        return task !== null && this.changingTaskIds().has(task.id);
    });
    protected readonly mealDate = computed(() => {
        const day = this.selectedTask()?.mealDate;
        return day === undefined || day === null ? null : calendarDate(day);
    });
}

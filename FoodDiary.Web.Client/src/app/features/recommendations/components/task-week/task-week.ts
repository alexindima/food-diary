import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiCardContentDirective, fdUiCardLoading, FdUiCardSkeletonDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../shared/i18n/user-date-time.pipe';
import { formatDateInputValue } from '../../../../shared/lib/local-date.utils';
import type { ClientTask } from '../../../../shared/models/dietologist.data';
import { shiftDay, taskDay, WEEK_LENGTH } from '../../lib/recommendation-view';
import { RecommendationsPlanFacade } from '../../lib/recommendations-plan.facade';
import { TaskRowsComponent } from '../task-rows/task-rows';

const DAY_DOTS = 3;
const SUNDAY_OFFSET = 6;
@Component({
    selector: 'fd-task-week',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        SkeletonComponent,
        UserDateTimePipe,
        TaskRowsComponent,
    ],
    templateUrl: './task-week.html',
    styleUrl: './task-week.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TaskWeekComponent {
    protected readonly plan = inject(RecommendationsPlanFacade);
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.plan.scheduled.isLoading(), this.plan.scheduled.hasValue()));
    protected readonly locale = injectCurrentLanguage();
    private readonly dated = computed(() => this.plan.dates().map(task => ({ task, date: taskDay(task, this.plan.zone()) })));
    protected readonly days = computed(() =>
        Array.from({ length: WEEK_LENGTH }, (_, index) => {
            const day = shiftDay(this.plan.week().start, index);
            const tasks = this.tasksOn(day);
            return {
                day,
                selected: day.toDateString() === this.plan.day()?.toDateString(),
                current: day.toDateString() === this.plan.today().toDateString(),
                count: tasks.length,
                dots: tasks.slice(0, DAY_DOTS),
            };
        }),
    );
    protected readonly done = computed(() => this.plan.dates().filter(task => task.status === 'Completed').length);
    protected readonly visible = computed(() => {
        const day = this.plan.day();
        const tasks = day === null ? [...this.plan.dates()] : this.tasksOn(day);
        return tasks.sort((left, right) => (left.dueAtUtc ?? '').localeCompare(right.dueAtUtc ?? ''));
    });
    protected readonly todaySelected = computed(() => this.plan.day()?.toDateString() === this.plan.today().toDateString());
    protected readonly end = computed(() => shiftDay(this.plan.week().start, SUNDAY_OFFSET));
    private tasksOn(day: Date): ClientTask[] {
        const key = formatDateInputValue(day);
        return this.dated()
            .filter(item => item.date === key)
            .map(item => item.task);
    }
    protected toggleScope(): void {
        if (this.plan.day() === null) {
            this.plan.selectDay(null);
        } else {
            this.plan.selectWeek(0);
        }
    }
}

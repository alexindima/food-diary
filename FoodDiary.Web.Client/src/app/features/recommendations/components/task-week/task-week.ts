import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../shared/i18n/user-date-time.pipe';
import { dueOn, shiftDay } from '../../lib/recommendation-view';
import { RecommendationsPlanFacade } from '../../lib/recommendations-plan.facade';
import { TaskRowsComponent } from '../task-rows/task-rows';

const DAY_DOTS = 3;
const SUNDAY_OFFSET = 6;
@Component({
    selector: 'fd-task-week',
    imports: [TranslatePipe, FdUiButtonComponent, SkeletonComponent, UserDateTimePipe, TaskRowsComponent],
    templateUrl: './task-week.html',
    styleUrl: './task-week.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TaskWeekComponent {
    protected readonly plan = inject(RecommendationsPlanFacade);
    protected readonly locale = injectCurrentLanguage();
    protected readonly days = computed(() =>
        Array.from({ length: 7 }, (_, index) => {
            const day = shiftDay(this.plan.week().start, index);
            const tasks = this.plan.dates().filter(task => dueOn(task, day));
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
        return this.plan
            .dates()
            .filter(task => day === null || dueOn(task, day))
            .sort((left, right) => (left.dueAtUtc ?? '').localeCompare(right.dueAtUtc ?? ''));
    });
    protected readonly todaySelected = computed(() => this.plan.day()?.toDateString() === this.plan.today().toDateString());
    protected readonly end = computed(() => shiftDay(this.plan.week().start, SUNDAY_OFFSET));
    protected toggleScope(): void {
        if (this.plan.day() === null) {
            this.plan.selectWeek(0);
        } else {
            this.plan.day.set(null);
        }
    }
}

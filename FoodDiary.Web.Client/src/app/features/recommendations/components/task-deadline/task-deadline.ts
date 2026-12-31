import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../shared/i18n/user-date-time.pipe';
import type { ClientTask } from '../../../../shared/models/dietologist.data';
import { profileInputFields } from '../../../../shared/platform/profile-instant';
import { calendarDate, dueOn, isOverdue } from '../../lib/recommendation-view';
import { RecommendationsPlanFacade } from '../../lib/recommendations-plan.facade';

@Component({
    selector: 'fd-task-deadline',
    imports: [TranslatePipe, UserDateTimePipe, FdUiIconComponent],
    templateUrl: './task-deadline.html',
    styleUrl: './task-deadline.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[class.late]': 'late()', '[class.today]': 'today()' },
})
export class TaskDeadlineComponent {
    private readonly plan = inject(RecommendationsPlanFacade);
    public readonly task = input.required<ClientTask>();
    protected readonly locale = injectCurrentLanguage();
    protected readonly today = computed(() => dueOn(this.task(), this.plan.today(), this.plan.zone()));
    protected readonly deadline = computed(() => {
        const { dueAtUtc, mealDate } = this.task();
        if (dueAtUtc === null) {
            return null;
        }
        const { date, time } = profileInputFields(new Date(dueAtUtc), this.plan.zone());
        return { day: calendarDate(mealDate ?? date), time };
    });
    protected readonly late = computed(() => isOverdue(this.task(), this.plan.now()));
}

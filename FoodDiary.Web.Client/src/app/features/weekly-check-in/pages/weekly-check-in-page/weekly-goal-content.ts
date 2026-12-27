import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { ErrorStateComponent } from '../../../../components/shared/error-state/error-state';
import type { WeeklyReviewViewModel } from '../../lib/weekly-check-in.types';
import type { WeeklyGoal } from '../../models/weekly-goal.data';
@Component({
    selector: 'fd-weekly-goal-content',
    imports: [ErrorStateComponent, FdUiButtonComponent, TranslatePipe],
    templateUrl: './weekly-goal-content.html',
    styleUrl: './weekly-goal-content.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeeklyGoalContentComponent {
    public readonly goal = input.required<WeeklyGoal | null>();
    public readonly closed = input.required<boolean>();
    public readonly loading = input.required<boolean>();
    public readonly failed = input.required<boolean>();
    public readonly hideSuggestion = input(false);
    public readonly suggestion = input<WeeklyReviewViewModel>();
    public readonly retry = output();
    public readonly editGoal = output();
    protected readonly emptyTitle = computed(() =>
        this.closed()
            ? 'WEEKLY_CHECK_IN.GOAL.CLOSED_TITLE'
            : (this.suggestion()?.focusTitleKey ?? 'WEEKLY_CHECK_IN.GOAL.CURRENT_EMPTY_TITLE'),
    );
    protected readonly emptyCopy = computed(() =>
        this.closed()
            ? 'WEEKLY_CHECK_IN.GOAL.CLOSED_EMPTY_COPY'
            : (this.suggestion()?.focusDescriptionKey ?? 'WEEKLY_CHECK_IN.GOAL.CURRENT_EMPTY_COPY'),
    );
    protected readonly action = computed(() => {
        if (this.closed()) {
            return 'WEEKLY_CHECK_IN.GOAL.CLOSED_ACTION';
        }
        if (this.goal() !== null) {
            return 'WEEKLY_CHECK_IN.GOAL.EDIT';
        }
        return this.suggestion() === undefined ? 'WEEKLY_CHECK_IN.GOAL.CREATE_CURRENT' : 'WEEKLY_CHECK_IN.GOAL.CREATE_NEXT';
    });
    protected readonly progress = computed(
        () => this.goal()?.progressDays ?? (this.hideSuggestion() ? undefined : this.suggestion()?.focusTarget),
    );
}

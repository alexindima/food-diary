import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { formatGoalHistoryDates } from '../../../../shared/lib/goal-history-date.utils';
import { GoalHistoryPager } from '../../../../shared/measurements/goal-history-pager';
import { MeasurementUnitPipe, MeasurementValuePipe } from '../../../../shared/measurements/measurement-display.pipe';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import type { WeightGoalHistoryItem } from '../../../../shared/models/user.data';
import { WeightHistoryFacade } from '../../lib/weight-history.facade';

type WeightGoalHistoryViewModel = WeightGoalHistoryItem & {
    dateRange: string;
    startDateLabel: string;
    endDateLabel: string | null;
    displayEndWeight: number;
    change: number;
    progress: number | null;
    statusKey: string;
};

const PERCENT_MAX = 100;

@Component({
    selector: 'fd-weight-goal-history-dialog',
    imports: [FdUiButtonComponent, LocalizedNumberPipe, FdUiDialogComponent, MeasurementUnitPipe, MeasurementValuePipe, TranslatePipe],
    templateUrl: './weight-goal-history-dialog.html',
    styleUrl: './weight-goal-history-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeightGoalHistoryDialogComponent {
    protected readonly measurements = inject(MeasurementSystemService);
    private readonly facade = inject(WeightHistoryFacade);
    private readonly dialogRef = inject(FdUiDialogRef<WeightGoalHistoryDialogComponent, void>);

    protected readonly locale = injectCurrentLanguage();

    protected readonly pager = new GoalHistoryPager<WeightGoalHistoryItem>(
        cursor => this.facade.getGoalHistoryPage(cursor),
        this.facade.desiredWeightSaveVersion,
    );

    protected readonly goals = computed<WeightGoalHistoryViewModel[]>(() => {
        const currentWeight = this.facade.latestWeight();
        const language = this.locale();
        return [...this.facade.weightGoalHistory().filter(goal => goal.status === 'Active'), ...this.pager.items()]
            .sort((a, b) => Number(b.status === 'Active') - Number(a.status === 'Active'))
            .map(goal => {
                const displayEndWeight =
                    goal.status === 'Active' ? (currentWeight ?? goal.startWeightKg) : (goal.endWeightKg ?? goal.startWeightKg);
                return {
                    ...goal,
                    ...formatGoalHistoryDates(goal.startedAtUtc, goal.endedAtUtc, language),
                    displayEndWeight,
                    change: displayEndWeight - goal.startWeightKg,
                    progress: goal.status === 'Active' ? this.calculateProgress(goal, displayEndWeight) : null,
                    statusKey: `WEIGHT_HISTORY.GOAL_STATUS_${goal.status.toUpperCase()}`,
                };
            });
    });

    protected readonly pagingMessage = computed(() => {
        if (this.pager.failed()) {
            return 'GOAL_HISTORY_PAGING.ERROR';
        }
        return this.pager.loaded() && this.goals().length === 0 ? 'GOAL_HISTORY_PAGING.EMPTY' : null;
    });

    protected close(): void {
        this.dialogRef.close();
    }

    private calculateProgress(goal: WeightGoalHistoryItem, currentWeight: number): number {
        const totalDistance = Math.abs(goal.targetWeightKg - goal.startWeightKg);
        if (totalDistance === 0) {
            return currentWeight === goal.targetWeightKg ? PERCENT_MAX : 0;
        }
        const direction = Math.sign(goal.targetWeightKg - goal.startWeightKg);
        const completed = (currentWeight - goal.startWeightKg) * direction;
        return Math.min(PERCENT_MAX, Math.max(0, (completed / totalDistance) * PERCENT_MAX));
    }
}

import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective, FdUiIconComponent } from 'fd-ui-kit';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { MeasurementUnitPipe, MeasurementValuePipe } from '../../../../shared/measurements/measurement-display.pipe';
import type { WeeklyReviewViewModel } from '../../lib/weekly-check-in.types';
import type { WeekSummary } from '../../models/weekly-check-in.data';
import type { WeeklyGoal } from '../../models/weekly-goal.data';

export type WeeklyReviewDialogData = {
    review: WeeklyReviewViewModel;
    week: WeekSummary;
    goal?: WeeklyGoal | null;
    period?: string;
};

@Component({
    selector: 'fd-weekly-review-dialog',
    imports: [
        FdUiCardSurfaceDirective,
        MeasurementValuePipe,
        MeasurementUnitPipe,
        LocalizedNumberPipe,
        TranslatePipe,
        FdUiDialogComponent,
        FdUiIconComponent,
    ],
    templateUrl: './weekly-review-dialog.html',
    styleUrl: './weekly-review-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeeklyReviewDialogComponent {
    protected readonly data = inject<WeeklyReviewDialogData>(FD_UI_DIALOG_DATA);
    protected readonly language = injectCurrentLanguage();
    protected readonly changes = [
        { kind: 'weight', key: 'WEEKLY_CHECK_IN.METRICS.WEIGHT', amount: change(this.data.week.weightStart, this.data.week.weightEnd) },
        { kind: 'length', key: 'WEEKLY_CHECK_IN.PAGE.WAIST', amount: change(this.data.week.waistStart, this.data.week.waistEnd) },
    ] as const;
}
function change(start: number | null, end: number | null): number | null {
    return start === null || end === null ? null : end - start;
}

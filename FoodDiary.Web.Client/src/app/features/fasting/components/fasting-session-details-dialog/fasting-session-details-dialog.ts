import { ChangeDetectionStrategy, Component, computed, inject, type Signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiDialogShellComponent } from 'fd-ui-kit/dialog-shell/fd-ui-dialog-shell';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { FastingCheckIn, FastingSession } from '../../../../shared/models/fasting.data';
import type { FastingCheckInViewModel } from '../../lib/fasting-page.types';
import { getFastingDurationDisplay } from '../../lib/fasting-session-state';
import { fastingDayKey, fastingTime } from '../../lib/fasting-time';
import { FastingCheckInChartComponent } from '../fasting-check-in-chart/fasting-check-in-chart';
import { FastingHistoryCheckInEntryComponent } from '../fasting-history-check-in-entry/fasting-history-check-in-entry';

export type FastingSessionDetailsDialogData = {
    session: FastingSession;
    now?: Signal<Date>;
    canRepeat?: boolean;
    timeZone: string | undefined;
    sessionTypeLabel: string;
    protocolDisplay: string;
    badgeKey: string;
    checkIns: readonly FastingCheckInViewModel[];
    chartCheckIns: readonly FastingCheckIn[];
};

@Component({
    selector: 'fd-fasting-session-details-dialog',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiDialogFooterDirective,
        FdUiDialogShellComponent,
        FdUiIconComponent,
        FastingCheckInChartComponent,
        FastingHistoryCheckInEntryComponent,
    ],
    templateUrl: './fasting-session-details-dialog.html',
    styleUrl: './fasting-session-details-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingSessionDetailsDialogComponent {
    protected readonly data = inject<FastingSessionDetailsDialogData>(FD_UI_DIALOG_DATA);
    private readonly translateService = inject(TranslateService);
    private readonly dialogRef = inject<FdUiDialogRef<FastingSessionDetailsDialogComponent, 'repeat'>>(FdUiDialogRef);

    protected readonly durationDisplay = computed(() =>
        getFastingDurationDisplay(this.data.session, this.data.session.endedAtUtc === null ? this.data.now?.() : undefined),
    );
    protected readonly interrupted = this.data.session.status === 'Interrupted' || this.data.badgeKey === 'FASTING.BADGE_ENDED_EARLY';
    protected readonly planIcon =
        this.data.session.planType === 'Cyclic' ? 'calendar_today' : this.data.session.planType === 'Extended' ? 'timer' : 'dark_mode';
    protected readonly period = computed(() => {
        const { session, timeZone } = this.data;
        const start = new Date(session.startedAtUtc);
        const end = session.endedAtUtc === null ? null : new Date(session.endedAtUtc);
        const date = new Intl.DateTimeFormat(this.translateService.currentLang() ?? 'en', {
            timeZone,
            day: 'numeric',
            month: 'short',
            year: 'numeric',
        });
        return {
            startDateLabel: date.format(start),
            startTime: fastingTime(start, timeZone),
            endDateLabel: end !== null && fastingDayKey(start, timeZone) !== fastingDayKey(end, timeZone) ? date.format(end) : null,
            endTime: end === null ? null : fastingTime(end, timeZone),
        };
    });

    protected repeat(): void {
        this.dialogRef.close('repeat');
    }
    protected close(): void {
        this.dialogRef.close();
    }
}

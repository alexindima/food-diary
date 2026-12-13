import { ChangeDetectionStrategy, Component, input, output, type Signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { UserDateTimePipe } from '../../../../shared/i18n/user-date-time.pipe';
import type { FastingSession } from '../../../../shared/models/fasting.data';
import type { getFastingDurationDisplay } from '../../lib/fasting-session-state';

export type RhythmDay = {
    dayKey: string;
    durationLabel: string;
    progress: number;
    completed: boolean;
};

type RecentSessionRow = {
    session: FastingSession;
    duration: Signal<ReturnType<typeof getFastingDurationDisplay>>;
    typeLabelKey: string;
    protocolLabel: string;
    statusKey: string;
};

@Component({
    selector: 'fd-fasting-redesign-history',
    imports: [TranslatePipe, UserDateTimePipe, LocalizedNumberPipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './fasting-redesign-history.html',
    styleUrl: './fasting-redesign-panels.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { style: 'display: contents' },
})
export class FastingRedesignHistoryComponent {
    public readonly currentLocale = input.required<string>();
    public readonly rhythmDays = input.required<readonly RhythmDay[]>();
    public readonly recentRows = input.required<readonly RecentSessionRow[]>();
    public readonly historyRequested = output();
    public readonly sessionDetailsRequested = output<FastingSession>();
}

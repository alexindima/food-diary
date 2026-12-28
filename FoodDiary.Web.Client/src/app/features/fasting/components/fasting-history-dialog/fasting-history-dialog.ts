import { ChangeDetectionStrategy, Component, computed, inject, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiDialogShellComponent } from 'fd-ui-kit/dialog-shell/fd-ui-dialog-shell';
import { FdUiEmptyStateComponent } from 'fd-ui-kit/empty-state/fd-ui-empty-state';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { resolveRussianPluralCategory } from '../../../../shared/i18n/russian-plural.utils';
import type { FastingSession } from '../../../../shared/models/fasting.data';
import type { FastingHistorySessionViewModel } from '../../lib/fasting-page.types';
import { getFastingDurationDisplay } from '../../lib/fasting-session-state';
import { fastingTime } from '../../lib/fasting-time';

export type FastingHistoryDialogData = {
    now: Signal<Date>;
    timeZone: Signal<string | undefined>;
    historyItems: Signal<readonly FastingHistorySessionViewModel[]>;
    canLoadMoreHistory: Signal<boolean>;
    isLoadingMoreHistory: Signal<boolean>;
    historyError: Signal<string | null>;
    onSessionOpen: (session: FastingSession) => void;
    onHistoryLoadMore: () => void;
};

@Component({
    selector: 'fd-fasting-history-dialog',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiDialogFooterDirective,
        FdUiDialogShellComponent,
        FdUiEmptyStateComponent,
        FdUiIconComponent,
    ],
    templateUrl: './fasting-history-dialog.html',
    styleUrl: './fasting-history-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingHistoryDialogComponent {
    protected readonly data = inject<FastingHistoryDialogData>(FD_UI_DIALOG_DATA);
    private readonly translateService = inject(TranslateService);
    private readonly dialogRef = inject<FdUiDialogRef<FastingHistoryDialogComponent, void>>(FdUiDialogRef);
    private readonly languageChange = toSignal(this.translateService.onLangChange);

    protected readonly months = computed(() => {
        this.languageChange();
        const locale = this.translateService.currentLang() ?? 'en';
        const timeZone = this.data.timeZone();
        const month = new Intl.DateTimeFormat(locale, { timeZone, month: 'long', year: 'numeric' });
        const date = new Intl.DateTimeFormat(locale, { timeZone, day: 'numeric', month: 'long' });
        const rows = this.data.historyItems().map(item => {
            const { session, badgeKey, checkInCount } = item;
            const start = new Date(session.startedAtUtc);
            return {
                session,
                badgeKey,
                month: month.format(start),
                dateLabel: date.format(start),
                time: fastingTime(start, timeZone),
                icon: session.planType === 'Cyclic' ? 'calendar_today' : session.planType === 'Extended' ? 'timer' : 'dark_mode',
                type: item.sessionTypeLabel,
                protocol: item.protocolDisplay,
                interrupted: session.status === 'Interrupted' || badgeKey === 'FASTING.BADGE_ENDED_EARLY',
                checkInCount,
                checkInKey: `FASTING.HISTORY_CHECK_INS_COUNT_${resolveRussianPluralCategory(checkInCount).toUpperCase()}`,
                duration: computed(() => getFastingDurationDisplay(session, session.endedAtUtc === null ? this.data.now() : undefined)),
            };
        });
        const groups = new Map<string, typeof rows>();
        for (const row of rows) {
            const group = groups.get(row.month);
            if (group !== undefined) {
                group.push(row);
            } else {
                groups.set(row.month, [row]);
            }
        }
        return Array.from(groups, ([label, sessions]) => ({ label, sessions }));
    });

    protected openSession(session: FastingSession): void {
        this.dialogRef.close();
        this.data.onSessionOpen(session);
    }

    protected close(): void {
        this.dialogRef.close();
    }
}

import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiDialogShellComponent } from 'fd-ui-kit/dialog-shell/fd-ui-dialog-shell';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { resolveTranslateLanguage } from '../../../../shared/i18n/translate-language.utils';
import { formatDateInputValue } from '../../../../shared/lib/local-date.utils';
import { MeasurementUnitPipe, MeasurementValuePipe } from '../../../../shared/measurements/measurement-display.pipe';
import { getMeasurementChangeTone } from '../../../../shared/measurements/measurement-goal';
import { MeasurementHistoryPager } from '../../../../shared/measurements/measurement-history-pager';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import type { WaistEntry } from '../../../../shared/models/waist-entry.data';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { WaistHistoryFacade } from '../../lib/waist-history.facade';
import { buildWaistEntryViewModels } from '../../lib/waist-history-chart.mapper';

export type WaistHistoryEntriesDialogResult = {
    action: 'edit' | 'remove';
    entry: WaistEntry;
};

export type WaistHistoryEntriesDialogData = {
    currentWaist: number | null;
    desiredWaistCm: number | null;
};

@Component({
    selector: 'fd-waist-history-entries-dialog',
    imports: [
        FdUiHintDirective,
        LocalizedNumberPipe,
        FdUiButtonComponent,
        FdUiDialogShellComponent,
        MeasurementUnitPipe,
        MeasurementValuePipe,
        TranslatePipe,
    ],
    templateUrl: './waist-history-entries-dialog.html',
    styleUrl: '../../pages/waist-history-page/waist-history-page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WaistHistoryEntriesDialogComponent {
    protected readonly measurements = inject(MeasurementSystemService);
    private readonly data = inject<WaistHistoryEntriesDialogData>(FD_UI_DIALOG_DATA);
    private readonly dialogRef = inject(FdUiDialogRef<WaistHistoryEntriesDialogComponent, WaistHistoryEntriesDialogResult>);
    private readonly translateService = inject(TranslateService);
    private readonly localDay = inject(CurrentLocalDayService);
    private readonly facade = inject(WaistHistoryFacade);

    protected readonly locale = injectCurrentLanguage();
    protected readonly pager = new MeasurementHistoryPager(dateTo => this.facade.getEntryHistoryPage(dateTo));

    protected readonly items = computed(() => {
        const today = formatDateInputValue(this.localDay.today());
        return buildWaistEntryViewModels(this.pager.entries(), resolveTranslateLanguage(this.translateService))
            .map((item, index, items) => {
                const olderEntry = items.at(index + 1)?.entry;
                const change = olderEntry === undefined ? null : item.entry.circumferenceCm - olderEntry.circumferenceCm;
                return {
                    ...item,
                    isToday: item.entry.date.startsWith(today),
                    change,
                    tone: getMeasurementChangeTone(change, this.data.currentWaist, this.data.desiredWaistCm),
                };
            })
            .slice(0, this.pager.visibleCount());
    });

    protected select(action: WaistHistoryEntriesDialogResult['action'], entry: WaistEntry): void {
        this.dialogRef.close({ action, entry });
    }
}

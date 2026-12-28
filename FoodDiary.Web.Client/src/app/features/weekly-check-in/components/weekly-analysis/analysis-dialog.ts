import { ChangeDetectionStrategy, Component, computed, DOCUMENT, effect, inject, model } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA, FdUiButtonComponent, FdUiDialogComponent, FdUiDialogFooterDirective, FdUiDialogRef } from 'fd-ui-kit';

import type { CalendarDate } from '../../../../shared/models/semantics/date-value';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { WeeklyAnalysisFacade } from '../../lib/weekly-analysis.facade';
import type { AnalysisPeriod } from '../../models/weekly-analysis.data';
import { AnalysisHistoryComponent } from './analysis-history';
import { AnalysisRemovalComponent } from './analysis-removal';
import { AnalysisReportComponent } from './analysis-report';

export type AnalysisDialogMode = 'weeks' | 'reader' | 'reports';

@Component({
    selector: 'fd-analysis-dialog',
    imports: [
        TranslatePipe,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiButtonComponent,
        AnalysisHistoryComponent,
        AnalysisRemovalComponent,
        AnalysisReportComponent,
    ],
    templateUrl: './analysis-dialog.html',
    styleUrl: './analysis-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalysisDialogComponent {
    private readonly document = inject(DOCUMENT);
    private readonly data = inject<{ mode: AnalysisDialogMode }>(FD_UI_DIALOG_DATA);
    protected readonly dialog = inject<FdUiDialogRef<AnalysisDialogComponent, CalendarDate>>(FdUiDialogRef);
    protected readonly vm = inject(WeeklyAnalysisFacade);
    protected readonly mobile = inject(ViewportService).isMobile;
    private readonly previousRemoval = this.vm.erased();
    public readonly mode = model(this.data.mode);
    protected readonly reading = computed(() => this.mode() === 'reader');
    protected readonly title = computed(() => {
        switch (this.mode()) {
            case 'weeks': {
                return 'WEEKLY_CHECK_IN.ANALYSIS.HISTORY';
            }
            case 'reports': {
                return 'WEEKLY_CHECK_IN.ANALYSIS.ARCHIVE';
            }
            case 'reader': {
                return this.vm.reading()?.period.trial === true
                    ? 'WEEKLY_CHECK_IN.ANALYSIS.TRIAL_REPORT'
                    : 'WEEKLY_CHECK_IN.ANALYSIS.READER_TITLE';
            }
        }
    });

    public constructor() {
        effect(() => {
            if (this.vm.erased() !== this.previousRemoval) {
                this.dialog.close();
            }
        });
    }

    protected print(): void {
        if (this.vm.reading() !== null && !this.vm.readingLoading()) {
            this.document.defaultView?.print();
        }
    }

    protected openReport(entry: AnalysisPeriod): void {
        this.vm.browsing.set(this.vm.report()?.period.id === entry.id ? null : entry);
        this.mode.set('reader');
    }
}

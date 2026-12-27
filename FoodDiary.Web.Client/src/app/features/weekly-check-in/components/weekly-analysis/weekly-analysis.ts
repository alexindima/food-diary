import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import type { CalendarDate } from '../../../../shared/models/semantics/date-value';
import { WeeklyAnalysisFacade } from '../../lib/weekly-analysis.facade';
import { AnalysisHistoryComponent } from './analysis-history';
import { AnalysisReportComponent } from './analysis-report';
import { AnalysisTrialComponent } from './analysis-trial';
@Component({
    selector: 'fd-weekly-analysis',
    imports: [TranslatePipe, FdUiButtonComponent, AnalysisTrialComponent, AnalysisReportComponent, AnalysisHistoryComponent],
    templateUrl: './weekly-analysis.html',
    styleUrl: './weekly-analysis.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeeklyAnalysisComponent {
    protected readonly vm = inject(WeeklyAnalysisFacade);
    public readonly chooseWeek = output<CalendarDate>();
    protected select(start: CalendarDate): void {
        this.vm.trialOpen.set(false);
        this.chooseWeek.emit(start);
    }
}

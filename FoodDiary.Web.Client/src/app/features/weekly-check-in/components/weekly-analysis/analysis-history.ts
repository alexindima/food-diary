import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { CalendarDatePipe } from '../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import type { CalendarDate } from '../../../../shared/models/semantics/date-value';
import { WeeklyAnalysisFacade } from '../../lib/weekly-analysis.facade';
@Component({
    selector: 'fd-analysis-history',
    imports: [TranslatePipe, CalendarDatePipe, FdUiButtonComponent],
    templateUrl: './analysis-history.html',
    styleUrl: './weekly-analysis.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalysisHistoryComponent {
    protected readonly vm = inject(WeeklyAnalysisFacade);
    protected readonly language = injectCurrentLanguage();
    public readonly chooseWeek = output<CalendarDate>();
}

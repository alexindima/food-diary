import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

import { CalendarDatePipe } from '../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { WeeklyAnalysisFacade } from '../../lib/weekly-analysis.facade';
import { AnalysisAdviceComponent } from './analysis-advice';
@Component({
    selector: 'fd-analysis-report',
    imports: [TranslatePipe, CalendarDatePipe, LocalizedNumberPipe, FdUiCardComponent, FdUiButtonComponent, AnalysisAdviceComponent],
    templateUrl: './analysis-report.html',
    styleUrl: './weekly-analysis.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalysisReportComponent {
    protected readonly vm = inject(WeeklyAnalysisFacade);
    protected readonly language = injectCurrentLanguage();
}

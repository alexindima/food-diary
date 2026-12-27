import { ChangeDetectionStrategy, Component, DOCUMENT, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

import { AuthService } from '../../../../services/auth.service';
import { CalendarDatePipe } from '../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { WeeklyAnalysisFacade } from '../../lib/weekly-analysis.facade';
import { AnalysisAdviceComponent } from './analysis-advice';
import { AnalysisRemovalComponent } from './analysis-removal';

@Component({
    selector: 'fd-analysis-report',
    imports: [
        RouterLink,
        TranslatePipe,
        CalendarDatePipe,
        LocalizedNumberPipe,
        FdUiCardComponent,
        FdUiButtonComponent,
        AnalysisAdviceComponent,
        AnalysisRemovalComponent,
    ],
    templateUrl: './analysis-report.html',
    styleUrl: './weekly-analysis.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalysisReportComponent {
    private readonly document = inject(DOCUMENT);
    protected readonly premium = inject(AuthService).isPremium;
    protected readonly vm = inject(WeeklyAnalysisFacade);
    protected readonly language = injectCurrentLanguage();

    protected download(): void {
        const report = this.vm.report();
        if (report === null) {
            return;
        }
        const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
        try {
            const anchor = this.document.createElement('a');
            anchor.href = url;
            anchor.download = `weekly-${report.period.localStart}.json`;
            anchor.click();
        } finally {
            URL.revokeObjectURL(url);
        }
    }
}

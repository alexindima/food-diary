import { afterRenderEffect, ChangeDetectionStrategy, Component, inject, output, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { AuthService } from '../../../../services/auth.service';
import { CalendarDatePipe } from '../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import type { CalendarDate } from '../../../../shared/models/semantics/date-value';
import { WeeklyAnalysisFacade } from '../../lib/weekly-analysis.facade';
import { AnalysisAdviceComponent } from './analysis-advice';
import { AnalysisFactsComponent } from './analysis-facts';

@Component({
    selector: 'fd-analysis-report',
    imports: [
        RouterLink,
        TranslatePipe,
        CalendarDatePipe,
        SkeletonComponent,
        FdUiButtonComponent,
        AnalysisAdviceComponent,
        AnalysisFactsComponent,
    ],
    templateUrl: './analysis-report.html',
    styleUrl: './analysis-report.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalysisReportComponent {
    protected readonly premium = inject(AuthService).isPremium;
    protected readonly vm = inject(WeeklyAnalysisFacade);
    protected readonly language = injectCurrentLanguage();

    public readonly chooseWeek = output<CalendarDate>();

    public constructor() {
        afterRenderEffect(() => {
            const period = this.vm.reading()?.period;
            if (period !== undefined) {
                untracked(() => {
                    this.vm.markRead(period);
                });
            }
        });
    }

    protected retry(): void {
        (this.vm.browsing() !== null ? this.vm.archive : this.vm.details).reload();
    }
}

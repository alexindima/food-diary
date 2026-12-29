import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, inject, output, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { AuthService } from '../../../../services/auth.service';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { parseLocalDateInputValue } from '../../../../shared/lib/local-date.utils';
import type { CalendarDate } from '../../../../shared/models/semantics/date-value';
import { ASSISTANT_AVAILABLE } from '../../../nutrition-assistant/contracts/assistant-availability';
import { WeeklyAnalysisFacade } from '../../lib/weekly-analysis.facade';
import { AnalysisAdviceComponent } from './analysis-advice';
import { AnalysisBodyTrendComponent } from './analysis-body-trend';
import { AnalysisFactsComponent } from './analysis-facts';
import { AnalysisNutrientsComponent } from './analysis-nutrients';

@Component({
    selector: 'fd-analysis-report',
    imports: [
        RouterLink,
        TranslatePipe,
        FdUiIconComponent,
        SkeletonComponent,
        FdUiButtonComponent,
        AnalysisAdviceComponent,
        AnalysisFactsComponent,
        AnalysisNutrientsComponent,
        AnalysisBodyTrendComponent,
    ],
    templateUrl: './analysis-report.html',
    styleUrl: './analysis-report.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalysisReportComponent {
    protected readonly assistantAvailable = inject(ASSISTANT_AVAILABLE);
    protected readonly premium = inject(AuthService).isPremium;
    protected readonly vm = inject(WeeklyAnalysisFacade);
    protected readonly language = injectCurrentLanguage();

    protected readonly dates = computed(() => {
        const report = this.vm.reading();
        if (report === null) {
            return '';
        }
        const start = parseLocalDateInputValue(report.period.localStart);
        const end = parseLocalDateInputValue(report.period.localEnd);
        return start !== null && end !== null && start <= end
            ? new Intl.DateTimeFormat(this.language(), { day: 'numeric', month: 'short', year: 'numeric' }).formatRange(start, end)
            : '';
    });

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

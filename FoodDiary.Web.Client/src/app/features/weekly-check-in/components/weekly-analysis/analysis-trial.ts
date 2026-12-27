import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { interval, map } from 'rxjs';

import { CalendarDatePipe } from '../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { WeeklyAnalysisFacade } from '../../lib/weekly-analysis.facade';
import type { AnalysisPeriod } from '../../models/weekly-analysis.data';
const MINUTE_MS = 60000;
const PERCENT = 100;
@Component({
    selector: 'fd-analysis-trial',
    imports: [TranslatePipe, CalendarDatePipe, FdUiCardComponent, FdUiButtonComponent],
    templateUrl: './analysis-trial.html',
    styleUrl: './weekly-analysis.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalysisTrialComponent {
    protected readonly vm = inject(WeeklyAnalysisFacade);
    protected readonly language = injectCurrentLanguage();
    private readonly now = toSignal(interval(MINUTE_MS).pipe(map(() => Date.now())), { initialValue: Date.now() });
    protected readonly trialProgress = computed(() => {
        const trial = this.vm.data()?.trial;
        if (trial === undefined || trial === null) {
            return 0;
        }
        const start = Date.parse(trial.startUtc);
        const duration = Date.parse(trial.endUtc) - start;
        return Math.min(PERCENT, Math.max(0, ((this.now() - start) * PERCENT) / duration));
    });
    protected readonly trialEnd = computed(() => {
        const trial = this.vm.data()?.trial;
        return trial !== null && trial !== undefined ? formatEnd(trial, this.language()) : '';
    });
}
function formatEnd(trial: AnalysisPeriod, language: string): string {
    const end = new Date(trial.endUtc);
    const options: Intl.DateTimeFormatOptions = {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZoneName: 'short',
    };
    try {
        return new Intl.DateTimeFormat(language, { ...options, timeZone: trial.timeZoneId }).format(end);
    } catch {
        return new Intl.DateTimeFormat(language, { ...options, timeZone: 'UTC' }).format(end);
    }
}

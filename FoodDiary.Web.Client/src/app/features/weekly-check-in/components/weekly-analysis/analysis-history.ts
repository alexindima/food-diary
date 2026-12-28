import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { formatDateInputValue, parseLocalDateInputValue } from '../../../../shared/lib/local-date.utils';
import { type CalendarDate, calendarDate } from '../../../../shared/models/semantics/date-value';
import { WeeklyAnalysisFacade } from '../../lib/weekly-analysis.facade';
import { addLocalDays, DAYS_PER_WEEK, formatWeekRange } from '../../lib/weekly-dates';
import type { AnalysisPeriod } from '../../models/weekly-analysis.data';

const RECENT_COUNT = 5;
type HistoryRow = {
    key: string;
    date: CalendarDate;
    period?: AnalysisPeriod;
    title: string;
    selected: boolean;
    status: string;
};

@Component({
    selector: 'fd-analysis-history',
    imports: [TranslatePipe, SkeletonComponent, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './analysis-history.html',
    styleUrl: './analysis-history.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalysisHistoryComponent {
    protected readonly vm = inject(WeeklyAnalysisFacade);
    private readonly language = injectCurrentLanguage();
    public readonly reportsOnly = input(false);
    public readonly chooseWeek = output<CalendarDate>();
    public readonly openReport = output<AnalysisPeriod>();
    protected readonly error = computed(() => (this.vm.before() !== undefined ? this.vm.older : this.vm.history).error() !== undefined);
    protected readonly loading = computed(() => this.vm.page() === undefined && !this.error());
    protected readonly pagination = computed(() => {
        const actions: string[] = [];
        if (this.error()) {
            actions.push('RETRY');
        } else if ((this.vm.page()?.nextBefore ?? null) !== null) {
            actions.push('OLDER');
        }
        if (this.vm.before() !== undefined) {
            actions.push('RECENT');
        }
        return actions;
    });
    private readonly recent = computed(() => this.vm.before() === undefined);
    private readonly active = computed(() => this.vm.browsing() ?? this.vm.active());
    private readonly entries = computed(() => {
        const weeks = this.vm.page()?.weeks ?? [];
        const active = this.active();
        return this.recent() && active?.trial === false ? [...weeks, active] : weeks;
    });
    private readonly periods = computed(() => {
        const periods = new Map<CalendarDate, AnalysisPeriod | undefined>();
        if (this.recent() && !this.reportsOnly()) {
            for (let i = 0; i < RECENT_COUNT; i++) {
                periods.set(calendarDate(formatDateInputValue(addLocalDays(this.vm.currentWeekStart(), -i * DAYS_PER_WEEK))), undefined);
            }
            periods.set(this.vm.week(), undefined);
        }
        for (const period of this.entries()) {
            if (this.include(period)) {
                periods.set(period.localStart, period);
            }
        }
        return periods;
    });
    protected readonly rows = computed(() => {
        const rows: HistoryRow[] = [];
        for (const [start, period] of this.periods()) {
            const date = parseLocalDateInputValue(start);
            if (date === null) {
                continue;
            }
            rows.push({
                key: start,
                date: start,
                period,
                title: formatWeekRange(date, this.language()),
                selected: this.reportsOnly() ? this.active()?.id === period?.id : start === this.vm.week(),
                status: this.label(start, period),
            });
        }
        rows.sort((a, b) => b.date.localeCompare(a.date));
        const trial = this.trialRow();
        if (trial !== null) {
            rows.unshift(trial);
        }
        return rows;
    });

    private readonly trial = computed(() => {
        const active = this.active();
        return this.vm.data()?.trial ?? (active?.trial === true ? active : null);
    });

    private readonly trialRow = computed((): HistoryRow | null => {
        const active = this.active();
        const trial = this.trial();
        if (!this.reportsOnly() || !this.recent() || trial?.status !== 'ready' || trial.id === this.vm.erased()) {
            return null;
        }
        return {
            key: trial.id,
            date: trial.localStart,
            period: trial,
            title: '',
            selected: active?.id === trial.id,
            status: this.label(trial.localStart, trial),
        };
    });

    private label(start: CalendarDate, period?: AnalysisPeriod): string {
        if (period !== undefined) {
            return this.vm.unread(period) ? 'WEEKLY_CHECK_IN.ANALYSIS.NEW_REPORT' : `WEEKLY_CHECK_IN.ANALYSIS.STATUS.${period.status}`;
        }
        return start === formatDateInputValue(this.vm.currentWeekStart())
            ? 'WEEKLY_CHECK_IN.WEEK_PICKER.CURRENT'
            : 'WEEKLY_CHECK_IN.ANALYSIS.WEEK_OVERVIEW';
    }

    private include(item: AnalysisPeriod): boolean {
        return !item.trial && item.id !== this.vm.erased() && (!this.reportsOnly() || item.status === 'ready');
    }

    protected select(row: HistoryRow): void {
        if (this.reportsOnly() && row.period !== undefined) {
            this.openReport.emit(row.period);
        } else {
            this.chooseWeek.emit(row.date);
        }
    }

    protected paginate(action: string): void {
        if (action === 'RETRY') {
            (this.vm.before() !== undefined ? this.vm.older : this.vm.history).reload();
            return;
        }
        this.vm.before.set(action === 'OLDER' ? (this.vm.page()?.nextBefore ?? undefined) : undefined);
    }
}

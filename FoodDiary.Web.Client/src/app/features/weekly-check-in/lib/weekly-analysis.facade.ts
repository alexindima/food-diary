import { afterRenderEffect, computed, DestroyRef, inject, Injectable, linkedSignal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, EMPTY } from 'rxjs';

import { formatDateInputValue, parseLocalDateInputValue } from '../../../shared/lib/local-date.utils';
import { type CalendarDate, calendarDate } from '../../../shared/models/semantics/date-value';
import { WeeklyAnalysisService } from '../api/weekly-analysis.service';
import { WeeklyCheckInFacade } from './weekly-check-in.facade';

const DAYS_PER_WEEK = 7;
function previousWeek(week: CalendarDate): CalendarDate {
    const date = parseLocalDateInputValue(week);
    if (date === null) {
        return week;
    }
    date.setDate(date.getDate() - DAYS_PER_WEEK);
    return calendarDate(formatDateInputValue(date));
}

@Injectable()
export class WeeklyAnalysisFacade {
    private readonly checkIn = inject(WeeklyCheckInFacade);
    private readonly service = inject(WeeklyAnalysisService);
    private readonly destroyRef = inject(DestroyRef);
    public readonly week = this.checkIn.selectedWeekStartIso;
    public readonly past = this.checkIn.isSelectedWeekPast;

    public readonly lookup = computed(() => (this.past() ? this.week() : previousWeek(this.week())));
    public readonly history = rxResource({
        params: this.lookup,
        stream: ({ params }) => this.service.history(params),
    });
    public readonly data = computed(() => (this.history.hasValue() ? this.history.value() : undefined));
    public readonly before = linkedSignal({ source: this.week, computation: (): CalendarDate | undefined => undefined });
    public readonly older = rxResource({
        params: () => (this.before() === undefined ? undefined : { week: this.lookup(), before: this.before() }),
        stream: ({ params }) => this.service.history(params.week, params.before),
    });
    public readonly page = computed(() => (this.before() === undefined ? this.data() : this.older.value()));
    public readonly trialOpen = linkedSignal(
        () => this.past() && this.data()?.selected?.trial === true && this.data()?.selected?.status === 'ready',
    );
    public readonly active = computed(() => {
        if (this.trialOpen()) {
            return this.data()?.trial;
        }
        const selected = this.data()?.selected;
        return this.past() && selected?.trial !== true ? selected : null;
    });
    public readonly details = rxResource({
        params: () => (this.active()?.status === 'ready' ? this.active()?.id : undefined),
        stream: ({ params }) => this.service.report(params),
    });
    public readonly report = computed(() => {
        const report = this.details.hasValue() ? this.details.value() : undefined;
        return report?.period.status === 'ready' && report.period.id === this.active()?.id ? report : null;
    });
    public readonly ready = computed(() => this.report() !== null);
    public readonly sections = computed(() => {
        const report = this.report();
        return report === null
            ? []
            : [
                  { key: 'STRENGTHS', items: report.strengths },
                  { key: 'OBSERVATIONS', items: report.observations },
                  { key: 'RECOMMENDATIONS', items: report.recommendations },
                  { key: 'FOCUS', items: report.focus === null ? [] : [report.focus] },
              ].filter(section => section.items.length > 0);
    });
    public constructor() {
        afterRenderEffect(() => {
            const period = this.report()?.period;
            if (period !== undefined && !period.viewed) {
                this.service
                    .markViewed(period.id)
                    .pipe(
                        catchError(() => EMPTY),
                        takeUntilDestroyed(this.destroyRef),
                    )
                    .subscribe();
            }
        });
    }
}

import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import {
    afterNextRender,
    afterRenderEffect,
    computed,
    DestroyRef,
    DOCUMENT,
    effect,
    inject,
    Injectable,
    linkedSignal,
    signal,
} from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, EMPTY, finalize, fromEvent, interval, map, of } from 'rxjs';

import { formatDateInputValue, parseLocalDateInputValue } from '../../../shared/lib/local-date.utils';
import { type CalendarDate, calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { WeeklyAnalysisService } from '../api/weekly-analysis.service';
import { WeeklyCheckInFacade } from './weekly-check-in.facade';

const DAYS_PER_WEEK = 7;
const REFRESH_MS = 60_000;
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
    private readonly document = inject(DOCUMENT);
    private readonly checkIn = inject(WeeklyCheckInFacade);
    private readonly service = inject(WeeklyAnalysisService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly route = inject(ActivatedRoute, { optional: true });
    private readonly router = inject(Router, { optional: true });
    public readonly deleting = signal(false);
    public readonly deleteFailed = signal(false);
    private readonly requested = toSignal(this.route?.queryParamMap.pipe(map(params => params.get('analysisId'))) ?? of(null), {
        initialValue: null,
    });
    public readonly linked = computed(() => this.requested() !== null);
    private readonly linkId = computed(() => {
        const id = this.requested();
        return id !== null && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iu.test(id)
            ? entityId<'weekly-analysis'>(id.toLowerCase())
            : undefined;
    });
    public readonly week = this.checkIn.selectedWeekStartIso;
    public readonly past = this.checkIn.isSelectedWeekPast;

    public readonly lookup = computed(() => (this.past() ? this.week() : previousWeek(this.week())));
    public readonly history = rxResource({
        params: this.lookup,
        stream: ({ params }) => this.service.history(params),
    });
    public readonly data = computed(() => (this.history.hasValue() ? this.history.value() : undefined));
    public readonly previousReady = computed(() => {
        const selected = this.data()?.selected;
        return !this.linked() && !this.past() && selected?.status === 'ready' && !selected.trial;
    });
    public readonly before = linkedSignal({ source: this.week, computation: (): CalendarDate | undefined => undefined });
    public readonly older = rxResource({
        params: () => (this.before() === undefined ? undefined : { week: this.lookup(), before: this.before() }),
        stream: ({ params }) => this.service.history(params.week, params.before),
    });
    public readonly page = computed(() => (this.before() === undefined ? this.data() : this.older.value()));
    public readonly trialOpen = linkedSignal(
        () => this.past() && this.data()?.selected?.trial === true && this.data()?.selected?.status === 'ready',
    );
    private readonly selection = computed(() => {
        if (this.trialOpen()) {
            return this.data()?.trial;
        }
        const selected = this.data()?.selected;
        return this.past() && selected?.trial !== true ? selected : null;
    });
    public readonly details = rxResource({
        params: () => (this.linked() ? this.linkId() : this.selection()?.status === 'ready' ? this.selection()?.id : undefined),
        stream: ({ params }) => this.service.report(params),
    });
    private readonly linkedPeriod = computed(() => {
        const period = this.details.hasValue() ? this.details.value().period : null;
        return period?.id === this.linkId() ? period : null;
    });
    public readonly active = computed(() => (this.linked() ? this.linkedPeriod() : this.selection()));
    public readonly confirming = linkedSignal({ source: this.active, computation: () => false });
    public readonly linkProblem = computed(() => this.linked() && !this.details.isLoading() && this.linkedPeriod() === null);
    public readonly retryLink = computed(() => {
        const error = this.details.error();
        return (
            this.linkProblem() &&
            this.linkId() !== undefined &&
            error !== undefined &&
            !(error instanceof HttpErrorResponse && [HttpStatusCode.NotFound, HttpStatusCode.Forbidden].includes(error.status))
        );
    });
    public readonly waiting = computed(() =>
        [this.active(), this.data()?.selected, this.data()?.trial].some(
            period => period?.status === 'pending' || period?.status === 'processing',
        ),
    );
    private readonly erased = signal<string | null>(null);
    public readonly report = computed(() => {
        const report = this.details.hasValue() ? this.details.value() : undefined;
        return report?.period.status === 'ready' && report.period.id !== this.erased() && report.period.id === this.active()?.id
            ? report
            : null;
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
    public toggleTrial(): void {
        this.trialOpen.set(this.active()?.trial !== true);
        if (this.linked()) {
            void this.router?.navigate([], {
                relativeTo: this.route,
                queryParams: { analysisId: null, weekStart: this.week() },
                queryParamsHandling: 'merge',
                replaceUrl: true,
            });
        }
    }

    public refresh(): void {
        this.history.reload();
        if (this.linked() && !this.ready()) {
            this.details.reload();
        }
    }

    public remove(): void {
        const id = this.report()?.period.id;
        if (id === undefined || !this.confirming() || this.deleting()) {
            return;
        }
        this.deleting.set(true);
        this.deleteFailed.set(false);
        this.service
            .remove(id)
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.deleting.set(false);
                }),
            )
            .subscribe({
                next: () => {
                    if (this.linkId() === id) {
                        void this.router?.navigate([], {
                            relativeTo: this.route,
                            queryParams: { analysisId: null },
                            queryParamsHandling: 'merge',
                            replaceUrl: true,
                        });
                    }
                    this.confirming.set(false);
                    this.history.reload();
                    this.older.reload();
                    this.erased.set(id);
                },
                error: () => {
                    this.deleteFailed.set(true);
                },
            });
    }

    public constructor() {
        afterNextRender(() => {
            fromEvent(this.document, 'visibilitychange')
                .pipe(takeUntilDestroyed(this.destroyRef))
                .subscribe(() => {
                    if (!this.document.hidden) {
                        this.refresh();
                    }
                });
            interval(REFRESH_MS)
                .pipe(takeUntilDestroyed(this.destroyRef))
                .subscribe(() => {
                    if (!this.document.hidden && this.waiting()) {
                        this.refresh();
                    }
                });
        });
        effect(() => {
            const period = this.linkedPeriod();
            if (period !== null && !period.trial) {
                const start = parseLocalDateInputValue(period.localStart);
                if (start !== null) {
                    this.checkIn.selectedWeek.set(start);
                }
            }
        });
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

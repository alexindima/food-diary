import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { afterNextRender, computed, DestroyRef, DOCUMENT, effect, inject, Injectable, linkedSignal, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, EMPTY, finalize, fromEvent, interval, map, of, Subject } from 'rxjs';

import { formatDateInputValue, parseLocalDateInputValue } from '../../../shared/lib/local-date.utils';
import { type CalendarDate, calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { WeeklyAnalysisService } from '../api/weekly-analysis.service';
import type { AnalysisPeriod, WeeklyAnalysisId } from '../models/weekly-analysis.data';
import { WeeklyCheckInFacade } from './weekly-check-in.facade';
import { addLocalDays, DAYS_PER_WEEK } from './weekly-dates';

const REFRESH_MS = 60_000;
function isUnavailable(error: unknown): boolean {
    return error instanceof HttpErrorResponse && [HttpStatusCode.NotFound, HttpStatusCode.Forbidden].includes(error.status);
}

function previousWeek(week: CalendarDate): CalendarDate {
    const date = parseLocalDateInputValue(week);
    if (date === null) {
        return week;
    }
    return calendarDate(formatDateInputValue(addLocalDays(date, -DAYS_PER_WEEK)));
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
    private readonly requested = toSignal(this.route?.queryParamMap.pipe(map(params => params.get('analysisId'))) ?? of(null), {
        initialValue: null,
    });
    public readonly linked = computed(() => this.requested() !== null);
    public readonly linkId = computed(() => {
        const id = this.requested();
        return id !== null && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iu.test(id)
            ? entityId<'weekly-analysis'>(id.toLowerCase())
            : undefined;
    });
    public readonly week = this.checkIn.selectedWeekStartIso;
    public readonly past = this.checkIn.isSelectedWeekPast;
    public readonly currentWeekStart = this.checkIn.currentWeekStart;
    public readonly daysLogged = computed(() => this.checkIn.thisWeek()?.daysLogged);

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
    public readonly page = computed(() => {
        if (this.before() === undefined) {
            return this.data();
        }
        return this.older.hasValue() ? this.older.value() : undefined;
    });
    private readonly selection = computed(() => {
        const selected = this.data()?.selected;
        return this.past() ? selected : null;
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
    public readonly linkProblem = computed(() => this.linked() && !this.details.isLoading() && this.linkedPeriod() === null);
    public readonly retryLink = computed(() => {
        const error = this.details.error();
        return this.linkProblem() && this.linkId() !== undefined && error !== undefined && !isUnavailable(error);
    });
    public readonly scheduled = computed(
        () => this.past() && !this.linked() && this.data()?.selected === null && this.data()?.expectingReport === true,
    );
    public readonly waiting = computed(
        () =>
            this.scheduled() ||
            [this.active(), this.data()?.selected, this.data()?.trial].some(
                period => period?.status === 'pending' || period?.status === 'processing',
            ),
    );
    public readonly erased = signal<WeeklyAnalysisId | null>(null);
    private readonly viewed = signal<ReadonlySet<WeeklyAnalysisId>>(new Set());
    public readonly report = computed(() => {
        const report = this.details.hasValue() ? this.details.value() : undefined;
        return report?.period.status === 'ready' && report.period.id !== this.erased() && report.period.id === this.active()?.id
            ? report
            : null;
    });
    public readonly ready = computed(() => this.report()?.period.trial === false && this.past());
    public readonly isNew = computed(() => {
        const period = this.report()?.period;
        return period !== undefined && this.unread(period);
    });
    // Browsing the archive must leave the page's selected week and its preview intact.
    public readonly browsing = linkedSignal({
        source: () => ({ week: this.week(), link: this.linkId() }),
        computation: (): AnalysisPeriod | null => null,
    });
    public readonly archive = rxResource({
        params: () => this.browsing()?.id,
        stream: ({ params }) => this.service.report(params),
    });
    public readonly reading = computed(() => {
        const period = this.browsing();
        if (period === null) {
            return this.report();
        }
        const report = this.archive.hasValue() ? this.archive.value() : undefined;
        return report?.period.status === 'ready' && report.period.id === period.id && period.id !== this.erased() ? report : null;
    });
    public readonly readingError = computed(() => {
        const error = (this.browsing() !== null ? this.archive : this.details).error();
        return error !== undefined && !isUnavailable(error);
    });
    public readonly readingLoading = computed(() => (this.browsing() !== null ? this.archive : this.details).isLoading());
    public readonly confirming = linkedSignal({ source: this.reading, computation: () => false });
    public readonly deleteFailed = linkedSignal({ source: this.reading, computation: () => false });
    public readonly previewAdvice = computed(() => {
        const report = this.report();
        return report?.quality?.ideas[0] ?? report?.focus ?? report?.recommendations.find(item => (item.suggestedFoods?.length ?? 0) > 0);
    });
    public readonly sections = computed(() => {
        const report = this.reading();
        if (report === null) {
            return [];
        }
        const sections = [
            { key: 'STRENGTHS', icon: 'check_circle', items: report.strengths },
            { key: 'OBSERVATIONS', icon: 'insights', items: report.observations },
            { key: 'RECOMMENDATIONS', icon: 'lightbulb_outline', items: report.recommendations },
            { key: 'FOCUS', icon: 'flag', items: report.focus === null ? [] : [report.focus] },
        ];
        sections.sort(
            (left, right) =>
                Number(Boolean(right.items[0]?.suggestedFoods?.length)) - Number(Boolean(left.items[0]?.suggestedFoods?.length)),
        );
        sections.unshift({ key: 'QUALITY', icon: 'restaurant_menu', items: report.quality?.ideas ?? [] });
        return sections
            .filter(section => section.items.length > 0)
            .map(section => ({
                ...section,
                foodLabel: section.key === 'QUALITY' ? 'ADDITIONS' : 'FOODS',
            }));
    });
    public clearLink(): void {
        if (this.linked()) {
            void this.router?.navigate([], {
                relativeTo: this.route,
                queryParams: { analysisId: null, weekStart: this.week() },
                queryParamsHandling: 'merge',
                replaceUrl: true,
            });
        }
    }

    private readonly historyRequests = new Subject<void>();
    public readonly historyRequested = this.historyRequests.asObservable();

    public openHistory(): void {
        this.before.set(undefined);
        this.historyRequests.next();
    }

    public download(): void {
        const report = this.reading();
        if (report === null || this.readingLoading()) {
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

    public unread(period: AnalysisPeriod): boolean {
        return period.status === 'ready' && !period.viewed && !this.viewed().has(period.id);
    }

    public markRead(period: AnalysisPeriod): void {
        if (!this.unread(period)) {
            return;
        }
        this.service
            .markViewed(period.id)
            .pipe(
                catchError(() => EMPTY),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe(() => {
                this.viewed.update(ids => new Set([...ids, period.id]));
            });
    }

    public refresh(): void {
        if (this.deleting()) {
            return;
        }
        this.history.reload();
        // A completed report keeps its ID when the diary changes. Revalidate
        // both the visible preview and any different report open in the archive.
        this.details.reload();
        this.archive.reload();
        this.older.reload();
    }

    private poll(): void {
        if (this.document.hidden || !this.waiting() || this.deleting()) {
            return;
        }
        this.history.reload();
        if (this.linked() && this.report() === null) {
            this.details.reload();
        }
    }

    public remove(): void {
        const id = this.reading()?.period.id;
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
                        this.clearLink();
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
                    this.poll();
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
    }
}

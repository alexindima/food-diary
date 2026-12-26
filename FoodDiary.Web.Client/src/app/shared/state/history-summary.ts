import { computed, DestroyRef, inject, type Signal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { finalize, type Observable, tap } from 'rxjs';

import { acceptCurrentResourceResult } from './resource-result';

export type HistorySummaryRequest<Filters> = {
    filters: Filters;
    summaryVersion: number;
    rollingMonthVersion: number | null;
};

type HistorySummary<Filters, Point> = {
    points: Signal<Point[]>;
    appliedFilters: Signal<Filters | null>;
    monthPoints: Signal<Point[]>;
    loading: Signal<boolean>;
    failed: Signal<boolean>;
    beginPage: (filters: Filters, updateMonth: boolean) => HistorySummaryRequest<Filters>;
    accept: (request: HistorySummaryRequest<Filters>, result: Point[]) => void;
    finish: (version: number) => void;
    load: (filters: Filters, updateMonth: boolean) => void;
    loadMonth: (filters: Filters) => void;
};

// Both the initial page and the chart can return the same summary. Keep the
// monthly trend independent when the selected chart period changes.
export function createHistorySummary<Filters, Point>(
    getSummary: (filters: Filters) => Observable<Point[]>,
    onMonthError: () => void,
): HistorySummary<Filters, Point> {
    // Keep the axis and measurements on the same response while the next period loads.
    const applied = signal<{ filters: Filters; points: Point[] } | null>(null);
    const trend = createRollingMonth(getSummary, onMonthError);
    const loading = signal(false);
    const failed = signal(false);
    let summaryVersion = 0;
    const requestedSummary = signal<HistorySummaryRequest<Filters> | undefined>(undefined);
    const summary = rxResource({
        params: requestedSummary,
        stream: resource =>
            getSummary(resource.params.filters).pipe(
                tap({
                    next: acceptCurrentResourceResult(resource, requestedSummary, result => {
                        accept(resource.params, result);
                    }),
                    error: acceptCurrentResourceResult(resource, requestedSummary, () => {
                        applied.set(null);
                        failed.set(true);
                    }),
                }),
                finalize(() => {
                    finish(resource.params.summaryVersion);
                }),
            ),
    });
    inject(DestroyRef).onDestroy(() => {
        loading.set(false);
    });

    function accept(request: HistorySummaryRequest<Filters>, result: Point[]): void {
        if (request.summaryVersion === summaryVersion) {
            applied.set({ filters: request.filters, points: result });
        }
        trend.apply(request.rollingMonthVersion, result);
    }

    function finish(version: number): void {
        if (version === summaryVersion) {
            loading.set(false);
        }
    }

    function begin(filters: Filters, updateMonth: boolean): HistorySummaryRequest<Filters> {
        summaryVersion++;
        failed.set(false);
        loading.set(true);
        return { filters, summaryVersion, rollingMonthVersion: updateMonth ? trend.begin() : null };
    }

    function beginPage(filters: Filters, updateMonth: boolean): HistorySummaryRequest<Filters> {
        const request = begin(filters, updateMonth);
        requestedSummary.set(undefined);
        summary.set(undefined);
        return request;
    }
    function load(filters: Filters, updateMonth: boolean): void {
        requestedSummary.set(begin(filters, updateMonth));
    }
    return {
        points: computed(() => applied()?.points ?? []),
        appliedFilters: computed(() => applied()?.filters ?? null),
        monthPoints: trend.points,
        loading: loading.asReadonly(),
        failed: failed.asReadonly(),
        beginPage,
        accept,
        finish,
        load,
        loadMonth: trend.load,
    };
}

type RollingMonth<Filters, Point> = {
    points: Signal<Point[]>;
    apply: (version: number | null, result: Point[]) => void;
    begin: () => number;
    load: (filters: Filters) => void;
};
function createRollingMonth<Filters, Point>(
    getSummary: (filters: Filters) => Observable<Point[]>,
    onMonthError: () => void,
): RollingMonth<Filters, Point> {
    const monthPoints = signal<Point[]>([]);
    let monthVersion = 0;
    let appliedMonthVersion = 0;
    const requestedMonth = signal<{ filters: Filters; version: number } | undefined>(undefined);
    const month = rxResource({
        params: requestedMonth,
        stream: resource =>
            getSummary(resource.params.filters).pipe(
                tap({
                    next: acceptCurrentResourceResult(resource, requestedMonth, result => {
                        applyMonth(resource.params.version, result);
                    }),
                    error: acceptCurrentResourceResult(resource, requestedMonth, onMonthError),
                }),
            ),
    });

    function applyMonth(version: number | null, result: Point[]): void {
        if (version !== null && version > appliedMonthVersion) {
            appliedMonthVersion = version;
            monthPoints.set(result);
        }
    }

    function begin(): number {
        requestedMonth.set(undefined);
        month.set(undefined);
        return ++monthVersion;
    }
    function load(filters: Filters): void {
        requestedMonth.set({ filters, version: ++monthVersion });
    }
    return { points: monthPoints.asReadonly(), begin, apply: applyMonth, load };
}

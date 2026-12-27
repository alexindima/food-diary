import { computed, DestroyRef, inject, type Signal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { finalize, type Observable, tap } from 'rxjs';

import { acceptCurrentResourceResult } from './resource-result';

export type HistorySummaryRequest<Filters> = {
    filters: Filters;
    summaryVersion: number;
};

type HistorySummary<Filters, Point> = {
    points: Signal<Point[]>;
    appliedFilters: Signal<Filters | null>;
    loading: Signal<boolean>;
    failed: Signal<boolean>;
    beginPage: (filters: Filters) => HistorySummaryRequest<Filters>;
    accept: (request: HistorySummaryRequest<Filters>, result: Point[]) => void;
    finish: (version: number) => void;
    load: (filters: Filters) => void;
};

// Page and chart requests compete for the same summary. Only the latest one can publish its result.
export function createHistorySummary<Filters, Point>(
    getSummary: (filters: Filters) => Observable<Point[]>,
): HistorySummary<Filters, Point> {
    // Keep the axis and measurements on the same response while the next period loads.
    const applied = signal<{ filters: Filters; points: Point[] } | null>(null);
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
    }

    function finish(version: number): void {
        if (version === summaryVersion) {
            loading.set(false);
        }
    }

    function begin(filters: Filters): HistorySummaryRequest<Filters> {
        summaryVersion++;
        failed.set(false);
        loading.set(true);
        return { filters, summaryVersion };
    }

    function beginPage(filters: Filters): HistorySummaryRequest<Filters> {
        const request = begin(filters);
        requestedSummary.set(undefined);
        summary.set(undefined);
        return request;
    }
    function load(filters: Filters): void {
        requestedSummary.set(begin(filters));
    }
    return {
        points: computed(() => applied()?.points ?? []),
        appliedFilters: computed(() => applied()?.filters ?? null),
        loading: loading.asReadonly(),
        failed: failed.asReadonly(),
        beginPage,
        accept,
        finish,
        load,
    };
}

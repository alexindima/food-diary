import { signal } from '@angular/core';
import { forkJoin, map, type Observable } from 'rxjs';

import { MS_PER_DAY } from '../../../shared/lib/time.constants';
import type { DashboardHydrationHistory, DashboardSnapshot } from '../../../shared/models/dashboard.data';
import type { HydrationEntry } from '../../../shared/models/hydration.data';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import type { HydrationEntryId } from '../../../shared/models/semantics/entity-id';
import type { HydrationActions } from '../../hydration/contracts/hydration-actions';
import { getDashboardDateUtc } from './dashboard-date.utils';

export type HydrationHistoryAction = { type: 'delete' | 'restore'; id: HydrationEntryId } | { type: 'open' } | { type: 'close' };
export type HydrationHistoryView = {
    entries: Array<HydrationEntry & { removed?: boolean }>;
    hasMore: boolean;
};

type Removal = {
    entry: HydrationEntry;
    index: number;
    retry?: Observable<HydrationEntry>;
};

// Keep undo rows separate from the server snapshot, including while a write is in flight.
export class HydrationHistorySession {
    public readonly open = signal(false);
    public readonly loading = signal(false);
    private readonly rows = signal<Removal[]>([]);

    // Closing history ends the undo session, but an in-flight DELETE still affects the glass.
    public readonly pendingDelete = signal<HydrationEntryId | null>(null);

    public close(): void {
        this.open.set(false);
        this.rows.set([]);
    }

    public view(history: DashboardHydrationHistory | null | undefined): HydrationHistoryView | null {
        const removed = this.rows();
        if (removed.length === 0) {
            return history ?? null;
        }
        const entries: HydrationHistoryView['entries'] = (history?.entries ?? []).filter(entry => this.find(entry.id) === undefined);
        for (const row of [...removed].sort((a, b) => a.index - b.index)) {
            entries.splice(row.index, 0, { ...row.entry, removed: true });
        }
        return { entries, hasMore: history?.hasMore ?? false };
    }

    public find(id: HydrationEntryId): Removal | undefined {
        return this.rows().find(row => row.entry.id === id);
    }

    public mark(entry: HydrationEntry, index: number): void {
        this.pendingDelete.set(entry.id);
        this.rows.update(rows => [...rows, { entry, index }]);
    }

    public forget(id: HydrationEntryId): void {
        this.rows.update(rows => rows.filter(row => row.entry.id !== id));
    }
}

// The dashboard uses the profile day. The hydration endpoint reads one UTC date.
// Ask only for UTC dates that could contain older entries, then filter at both local midnights.
export function loadOlderHydration(
    day: Date,
    localDate: (instant: Date) => Date,
    { history, totalMl }: { history: DashboardHydrationHistory; totalMl: number },
    fetch: HydrationActions['getEntriesUtc'],
): Observable<DashboardHydrationHistory> {
    const midnight = getDashboardDateUtc(day).getTime();
    const sameDay = (instant: Date): boolean => localDate(instant).getTime() === day.getTime();
    const dates = [midnight];
    if (sameDay(new Date(midnight - 1))) {
        dates.unshift(midnight - MS_PER_DAY);
    }
    if (sameDay(new Date(midnight + MS_PER_DAY))) {
        dates.push(midnight + MS_PER_DAY);
    }
    const oldest = history.entries.at(-1);
    const cutoff = oldest === undefined ? Infinity : Date.parse(oldest.timestampUtc);
    const requests = dates
        .filter(date => date <= cutoff)
        .map(date => {
            const iso = new Date(date).toISOString();
            return fetch(calendarDate(iso.slice(0, iso.indexOf('T'))));
        });
    return forkJoin(requests).pipe(
        map(batches => {
            const fetched = new Map(
                batches
                    .flat()
                    .filter(entry => sameDay(new Date(entry.timestampUtc)))
                    .map(entry => [entry.id, entry]),
            );
            // The day endpoint overlaps the snapshot. A matching sum alone cannot detect a
            // recent entry removed in another tab while the panel was closed.
            const endUtc = (Math.floor(cutoff / MS_PER_DAY) + 1) * MS_PER_DAY;
            for (const entry of history.entries) {
                const time = Date.parse(entry.timestampUtc);
                if (time >= endUtc) {
                    continue;
                }
                const current = fetched.get(entry.id);
                if (current?.amountMl !== entry.amountMl || Date.parse(current.timestampUtc) !== time) {
                    throw new Error('Hydration history changed while loading');
                }
                fetched.delete(entry.id);
            }
            const older = [...fetched.values()];
            older.sort(compareHydrationEntries);
            const entries = [...history.entries, ...older];
            if (
                older.length === 0 ||
                older.some(entry => Date.parse(entry.timestampUtc) > cutoff) ||
                entries.reduce((sum, entry) => sum + entry.amountMl, 0) !== totalMl
            ) {
                throw new Error('Hydration history changed while loading');
            }
            return { entries, hasMore: false };
        }),
    );
}

function compareHydrationEntries(a: HydrationEntry, b: HydrationEntry): number {
    const order = Date.parse(b.timestampUtc) - Date.parse(a.timestampUtc);
    return order === 0 ? b.id.localeCompare(a.id) : order;
}

// A successful POST is authoritative even if the following silent refresh fails.
export function withRestoredHydration(snapshot: DashboardSnapshot, entry: HydrationEntry): DashboardSnapshot {
    const history = snapshot.hydrationHistory;
    const daily = snapshot.hydration;
    if (daily === null || daily === undefined || history?.entries.some(item => item.id === entry.id) === true) {
        return snapshot;
    }
    const entries = [...(history?.entries ?? []), entry].sort(compareHydrationEntries);
    return {
        ...snapshot,
        hydration: { ...daily, totalMl: daily.totalMl + entry.amountMl },
        hydrationHistory: { entries, hasMore: history?.hasMore ?? false },
    };
}

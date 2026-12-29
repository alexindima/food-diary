import { firstValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { nutritionSnapshotFixture } from '../../../../testing/nutrition-details.fixtures';
import type { HydrationEntry } from '../../../shared/models/hydration.data';
import { calendarDate, utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { dateInProfileZone } from '../../../shared/platform/profile-calendar-day';
import type { HydrationActions } from '../../hydration/contracts/hydration-actions';
import { HydrationHistorySession, loadOlderHydration, withRestoredHydration } from './hydration-history';

const DAY = new Date('2026-10-28T00:00:00');
const TOTAL = 500;
const RECENT: HydrationEntry = { id: entityId<'hydration-entry'>('late'), amountMl: 250, timestampUtc: utcInstant('2026-10-29T01:00:00Z') };
const EARLY: HydrationEntry = { id: entityId<'hydration-entry'>('early'), amountMl: 250, timestampUtc: utcInstant('2026-10-28T10:00:00Z') };
const MIDDAY: HydrationEntry = { id: entityId<'hydration-entry'>('noon'), amountMl: 250, timestampUtc: utcInstant('2026-10-28T16:00:00Z') };
const DAILY = { dateUtc: calendarDate('2026-10-28'), totalMl: EARLY.amountMl, goalMl: null };

const PROFILE_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });

function profileDate(instant: Date): Date {
    return dateInProfileZone(PROFILE_DAY, instant.getTime());
}

describe('Hydration history day boundary and consistency', () => {
    it('fetches both UTC dates for an empty first page and orders portions inside the local day', async () => {
        const tomorrow = { ...RECENT, id: entityId<'hydration-entry'>('next'), timestampUtc: utcInstant('2026-10-29T04:00:00Z') };
        const fetch = vi
            .fn<HydrationActions['getEntriesUtc']>()
            .mockReturnValueOnce(of([EARLY]))
            .mockReturnValueOnce(of([tomorrow, RECENT]));
        const result = loadOlderHydration(DAY, profileDate, { history: { entries: [], hasMore: true }, totalMl: TOTAL }, fetch);
        await expect(firstValueFrom(result)).resolves.toEqual({ entries: [RECENT, EARLY], hasMore: false });
        expect(fetch.mock.calls).toEqual([['2026-10-28'], ['2026-10-29']]);
    });

    it('keeps newer rows outside the requested UTC batch while checking overlap', async () => {
        const fetch = vi.fn<HydrationActions['getEntriesUtc']>().mockReturnValue(of([MIDDAY, EARLY]));
        const history = { entries: [RECENT, MIDDAY], hasMore: true };
        const result = loadOlderHydration(DAY, profileDate, { history, totalMl: TOTAL + EARLY.amountMl }, fetch);
        await expect(firstValueFrom(result)).resolves.toEqual({ entries: [RECENT, MIDDAY, EARLY], hasMore: false });
        expect(fetch).toHaveBeenCalledExactlyOnceWith('2026-10-28');
    });

    it.each([
        { reason: 'no additional entry', entries: [MIDDAY], totalMl: TOTAL },
        { reason: 'mismatched total', entries: [MIDDAY, EARLY], totalMl: MIDDAY.amountMl },
        { reason: 'newer entry', entries: [MIDDAY, { ...EARLY, timestampUtc: utcInstant('2026-10-28T17:00:00Z') }], totalMl: TOTAL },
    ])('rejects an inconsistent older page with $reason', async ({ entries, totalMl }) => {
        const history = { entries: [MIDDAY], hasMore: true };
        const result = loadOlderHydration(DAY, profileDate, { history, totalMl }, () => of(entries));
        await expect(firstValueFrom(result)).rejects.toThrow('Hydration history changed while loading');
        expect(history.entries).toEqual([MIDDAY]);
    });
});

describe('Hydration restoration', () => {
    it('keeps undo available during a partial refresh until the panel closes', () => {
        const session = new HydrationHistorySession();
        session.mark(EARLY, 0);
        expect(session.view(null)).toEqual({ entries: [{ ...EARLY, removed: true }], hasMore: false });
        session.close();
        expect(session.view(null)).toBeNull();
    });

    it('restores an absent history once and leaves snapshots without a daily total untouched', () => {
        const empty = nutritionSnapshotFixture([], { hydration: null });
        expect(withRestoredHydration(empty, MIDDAY)).toBe(empty);
        const initial = nutritionSnapshotFixture([], { hydration: DAILY });
        const restored = withRestoredHydration(initial, MIDDAY);
        expect(restored.hydration?.totalMl).toBe(TOTAL);
        expect(restored.hydrationHistory).toEqual({ entries: [MIDDAY], hasMore: false });
        expect(withRestoredHydration(restored, MIDDAY)).toBe(restored);
        expect(initial.hydration?.totalMl).toBe(EARLY.amountMl);
    });
});

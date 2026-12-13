import { computed, type DestroyRef } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AutosaveQueue } from './autosave-queue';

const DEBOUNCE_MS = 100;

function createDestroyRef(): DestroyRef {
    return { onDestroy: vi.fn(() => vi.fn()) } as unknown as DestroyRef;
}

describe('AutosaveQueue', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('restarts the debounce interval after each edit and saves only the latest value', () => {
        vi.useFakeTimers();
        const persist = vi.fn();
        const queue = new AutosaveQueue<string>(createDestroyRef(), DEBOUNCE_MS, () => false, persist);

        const unsaved = computed(() => queue.hasPending());
        expect(unsaved()).toBe(false);
        queue.schedule('first');
        expect(unsaved()).toBe(true);
        vi.advanceTimersByTime(DEBOUNCE_MS - 1);
        queue.schedule('latest');

        vi.advanceTimersByTime(DEBOUNCE_MS - 1);
        expect(persist).not.toHaveBeenCalled();
        expect(unsaved()).toBe(true);

        vi.advanceTimersByTime(1);
        expect(persist).toHaveBeenCalledExactlyOnceWith('latest');
        expect(queue.hasPending()).toBe(false);
        expect(unsaved()).toBe(false);
    });

    it('keeps pending value while busy and flushes it when scheduled again', () => {
        vi.useFakeTimers();
        let isBusy = true;
        const persist = vi.fn();
        const queue = new AutosaveQueue<string>(createDestroyRef(), DEBOUNCE_MS, () => isBusy, persist);

        queue.schedule('pending');
        vi.advanceTimersByTime(DEBOUNCE_MS);

        expect(persist).not.toHaveBeenCalled();
        expect(queue.hasPending()).toBe(true);

        isBusy = false;
        queue.scheduleIfPending();
        vi.advanceTimersByTime(DEBOUNCE_MS);

        expect(persist).toHaveBeenCalledWith('pending');
        expect(queue.hasPending()).toBe(false);
    });

    it('persists an explicit null after a busy interval delays the queued save', () => {
        vi.useFakeTimers();
        let busy = false;
        const persist = vi.fn<(value: string | null) => void>();
        const queue = new AutosaveQueue<string | null>(createDestroyRef(), DEBOUNCE_MS, () => busy, persist);

        queue.schedule('previous value');
        queue.schedule(null);
        busy = true;
        vi.advanceTimersByTime(DEBOUNCE_MS);
        expect(persist).not.toHaveBeenCalled();
        expect(queue.hasPending()).toBe(true);

        busy = false;
        queue.scheduleIfPending();
        vi.advanceTimersByTime(DEBOUNCE_MS);
        expect(persist).toHaveBeenCalledExactlyOnceWith(null);
        expect(queue.hasPending()).toBe(false);
    });

    it('flushes immediate value and clears pending state', () => {
        const persist = vi.fn();
        const queue = new AutosaveQueue<string>(createDestroyRef(), DEBOUNCE_MS, () => false, persist);

        queue.schedule('pending');
        queue.flushNow('current');

        expect(persist).toHaveBeenCalledWith('current');
        expect(queue.hasPending()).toBe(false);
    });

    it('restores pending value only when queue is empty', () => {
        vi.useFakeTimers();
        const persist = vi.fn();
        const queue = new AutosaveQueue<string>(createDestroyRef(), DEBOUNCE_MS, () => false, persist);

        queue.restore('restored');
        queue.restore('ignored');
        queue.scheduleIfPending();
        vi.advanceTimersByTime(DEBOUNCE_MS);

        expect(persist).toHaveBeenCalledWith('restored');
    });
});

describe('AutosaveQueue cancelled debounce recovery', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('does not let an old timer automatically retry a failed immediate flush', () => {
        vi.useFakeTimers();
        const persist = vi.fn();
        const queue = new AutosaveQueue<string>(createDestroyRef(), DEBOUNCE_MS, () => false, persist);
        persist.mockImplementationOnce(() => {
            queue.restore('failed');
        });

        queue.schedule('draft');
        queue.flushNow('current');
        vi.advanceTimersByTime(DEBOUNCE_MS);

        expect(persist).toHaveBeenCalledExactlyOnceWith('current');
        expect(queue.hasPending()).toBe(true);
        queue.flushNow('retry');
        expect(persist).toHaveBeenLastCalledWith('retry');
        expect(queue.hasPending()).toBe(false);
    });

    it('keeps a restored value idle after clearing until explicitly scheduled again', () => {
        vi.useFakeTimers();
        const persist = vi.fn();
        const queue = new AutosaveQueue<string>(createDestroyRef(), DEBOUNCE_MS, () => false, persist);

        queue.schedule('discarded');
        queue.clearPending();
        queue.restore('restored');
        vi.advanceTimersByTime(DEBOUNCE_MS);

        expect(persist).not.toHaveBeenCalled();
        expect(queue.hasPending()).toBe(true);
        queue.scheduleIfPending();
        vi.advanceTimersByTime(DEBOUNCE_MS);
        expect(persist).toHaveBeenCalledExactlyOnceWith('restored');
    });
});

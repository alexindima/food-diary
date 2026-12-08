import { DOCUMENT } from '@angular/common';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { expect, it, vi } from 'vitest';

import { adminVisibleRefresh } from './admin-visible-refresh';

it('does not schedule document refreshes outside of the browser', () => {
    TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: 'server' }] });
    const next = vi.fn();
    const complete = vi.fn();

    TestBed.runInInjectionContext(adminVisibleRefresh).subscribe({ next, complete });

    expect(next).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledOnce();
});

it('refreshes every ten seconds while visible and immediately when shown again', async () => {
    vi.useFakeTimers();
    const browserDocument = TestBed.inject(DOCUMENT);
    const visibility = vi.spyOn(browserDocument, 'hidden', 'get').mockReturnValue(false);
    const refresh = vi.fn();
    const subscription = TestBed.runInInjectionContext(adminVisibleRefresh).subscribe(refresh);
    const interval = 10_000;

    try {
        await vi.advanceTimersByTimeAsync(interval - 1);
        expect(refresh).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(refresh).toHaveBeenCalledTimes(1);

        visibility.mockReturnValue(true);
        browserDocument.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(interval);
        expect(refresh).toHaveBeenCalledTimes(1);

        visibility.mockReturnValue(false);
        browserDocument.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(0);
        expect(refresh).toHaveBeenCalledTimes(2);

        subscription.unsubscribe();
        await vi.advanceTimersByTimeAsync(interval);
        expect(refresh).toHaveBeenCalledTimes(2);
    } finally {
        subscription.unsubscribe();
        visibility.mockRestore();
        vi.useRealTimers();
    }
});

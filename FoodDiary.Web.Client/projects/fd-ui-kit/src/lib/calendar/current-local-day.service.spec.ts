import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { expect, it, onTestFinished, vi } from 'vitest';

import { CurrentLocalDayService } from './current-local-day.service';

it('keeps the day of the server render without scheduling midnight updates or handling focus', () => {
    const oneSecondMs = 1000;
    vi.useFakeTimers({ now: new Date('2026-01-01T23:59:59') });
    onTestFinished(() => {
        vi.useRealTimers();
    });
    TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: 'server' }] });
    const timers = vi.getTimerCount();
    const clock = TestBed.inject(CurrentLocalDayService);
    const renderedDay = clock.today();
    expect(vi.getTimerCount()).toBe(timers);

    vi.advanceTimersByTime(oneSecondMs);
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(clock.today()).toBe(renderedDay);
});

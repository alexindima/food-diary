import { DOCUMENT } from '@angular/common';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DashboardLocalDayFacade } from './dashboard-local-day.facade';

const BEFORE_MIDNIGHT = new Date('2026-10-02T23:59:59');
const NEXT_DAY = new Date('2026-10-03T00:00:00');
const MIDNIGHT_DELAY_MS = 1000;

afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
});

describe('Dashboard local day clock', () => {
    it('updates at each local midnight and schedules the following calendar day', () => {
        const service = setup();
        const changed = vi.fn();
        service.changes.subscribe(changed);
        vi.advanceTimersByTime(MIDNIGHT_DELAY_MS);
        expect(service.today()).toEqual(NEXT_DAY);
        expect(changed).toHaveBeenCalledTimes(1);
        const followingDay = new Date(NEXT_DAY);
        followingDay.setDate(followingDay.getDate() + 1);
        vi.advanceTimersByTime(followingDay.getTime() - NEXT_DAY.getTime());
        expect(service.today()).toEqual(followingDay);
        expect(changed).toHaveBeenCalledTimes(2);
    });

    it('catches up on focus when a suspended tab missed the timer', () => {
        const service = setup();
        const doc = TestBed.inject(DOCUMENT);
        vi.setSystemTime(NEXT_DAY);
        doc.defaultView?.dispatchEvent(new Event('focus'));
        expect(service.today()).toEqual(NEXT_DAY);
    });

    it('catches up when the document becomes visible and does not react while hidden', () => {
        const service = setup();
        const doc = TestBed.inject(DOCUMENT);
        const visibility = vi.spyOn(doc, 'visibilityState', 'get').mockReturnValue('hidden');
        vi.setSystemTime(NEXT_DAY);
        doc.dispatchEvent(new Event('visibilitychange'));
        expect(service.today()).toEqual(new Date('2026-10-02T00:00:00'));
        visibility.mockReturnValue('visible');
        doc.dispatchEvent(new Event('visibilitychange'));
        expect(service.today()).toEqual(NEXT_DAY);
        visibility.mockRestore();
    });

    it('emits the new day once when a tab receives both visibility and focus on resume', () => {
        const service = setup();
        const doc = TestBed.inject(DOCUMENT);
        const visibility = vi.spyOn(doc, 'visibilityState', 'get').mockReturnValue('visible');
        const changed = vi.fn();
        service.changes.subscribe(changed);

        vi.setSystemTime(NEXT_DAY);
        doc.dispatchEvent(new Event('visibilitychange'));
        doc.defaultView?.dispatchEvent(new Event('focus'));

        expect(service.today()).toEqual(NEXT_DAY);
        expect(changed).toHaveBeenCalledExactlyOnceWith(NEXT_DAY);
        expect(vi.getTimerCount()).toBe(1);
        visibility.mockRestore();
    });
});

describe('Dashboard profile day clock', () => {
    it('does not schedule browser timers on the server', () => {
        const clock = setup('server');
        vi.setSystemTime(new Date('2026-03-15T11:00:00Z'));
        clock.setTimeZone('Pacific/Kiritimati');
        expect(clock.refresh()).toEqual(new Date('2026-03-16T00:00:00'));
        expect(vi.getTimerCount()).toBe(0);
    });

    it('ticks at profile midnight and resumes in the profile zone with a single timer', () => {
        const clock = setup();
        vi.setSystemTime(new Date('2026-12-31T18:14:59Z'));
        clock.setTimeZone('Asia/Kathmandu');
        clock.refresh();
        const changed = vi.fn();
        clock.changes.subscribe(changed);
        expect(clock.today()).toEqual(new Date('2026-12-31T00:00:00'));
        vi.advanceTimersByTime(2 * MIDNIGHT_DELAY_MS);
        expect(clock.today()).toEqual(new Date('2027-01-01T00:00:00'));
        expect(changed).toHaveBeenCalledTimes(1);
        vi.setSystemTime(new Date('2027-01-01T18:16:00Z'));
        TestBed.inject(DOCUMENT).defaultView?.dispatchEvent(new Event('focus'));
        expect(clock.today()).toEqual(new Date('2027-01-02T00:00:00'));
        expect(vi.getTimerCount()).toBe(1);
    });

    it('falls back to the device zone when the profile zone is missing or unknown', () => {
        const clock = setup();
        clock.setTimeZone('Pacific/Kiritimati');
        clock.setTimeZone('Unknown/City');
        expect(clock.timeZoneId()).toBe(new Intl.DateTimeFormat().resolvedOptions().timeZone);
        expect(clock.today()).toEqual(new Date('2026-10-02T00:00:00'));
        expect(vi.getTimerCount()).toBe(1);
    });

    it('removes its timer and resume listeners on destruction', () => {
        const service = setup();
        const doc = TestBed.inject(DOCUMENT);
        TestBed.resetTestingModule();
        expect(vi.getTimerCount()).toBe(0);
        vi.setSystemTime(NEXT_DAY);
        doc.defaultView?.dispatchEvent(new Event('focus'));
        doc.dispatchEvent(new Event('visibilitychange'));
        expect(service.today()).toEqual(new Date('2026-10-02T00:00:00'));
    });
});

function setup(platform = 'browser'): DashboardLocalDayFacade {
    vi.useFakeTimers();
    vi.setSystemTime(BEFORE_MIDNIGHT);
    TestBed.configureTestingModule({ providers: [DashboardLocalDayFacade, { provide: PLATFORM_ID, useValue: platform }] });
    return TestBed.inject(DashboardLocalDayFacade);
}

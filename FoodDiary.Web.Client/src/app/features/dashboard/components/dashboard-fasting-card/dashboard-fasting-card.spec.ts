import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { buildFastingCycle, buildFastingTimeline } from '../../../../shared/lib/fasting-timeline';
import { HOURS_PER_DAY, MS_PER_HOUR, MS_PER_SECOND } from '../../../../shared/lib/time.constants';
import type { FastingSession } from '../../../../shared/models/fasting.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { FASTING_CHECK_IN_ACTIONS } from '../../../fasting/contracts/fasting-check-in-actions';
import { shouldPrioritizeDashboardFasting } from '../../lib/dashboard-fasting-priority';
import { DashboardFastingCardComponent } from './dashboard-fasting-card';
import { buildFastingScale } from './dashboard-fasting-timeline';

const CYCLE_LENGTH = 3;
const TWELVE_HOURS = 12;
const EIGHTEEN_HOURS = 18;
const THIRTY_HOURS = 30;
const TWO_DAYS = 48;
const SCALE_LIMIT = 36;
const HALF = 50;
const THREE_QUARTERS = 75;
const FULL = 100;

describe('dashboard fasting priority', () => {
    it('prioritizes an ongoing extended fast, but not completed or future sessions', () => {
        const session = createSession();
        const now = Date.parse('2026-04-12T12:00:00Z');
        expect(shouldPrioritizeDashboardFasting(session, now)).toBe(true);
        expect(shouldPrioritizeDashboardFasting(null, now)).toBe(false);
        expect(shouldPrioritizeDashboardFasting({ ...session, endedAtUtc: utcInstant('2026-04-12T11:00:00Z') }, now)).toBe(false);
        expect(shouldPrioritizeDashboardFasting({ ...session, startedAtUtc: utcInstant('2026-04-13T00:00:00Z') }, now)).toBe(false);
    });

    it('prioritizes the open fast even after its target passes', () => {
        const session = {
            ...createSession(),
            planType: 'Intermittent' as const,
            initialPlannedDurationHours: TWELVE_HOURS,
            plannedDurationHours: TWELVE_HOURS,
        };
        expect(shouldPrioritizeDashboardFasting(session, Date.parse('2026-04-12T11:59:59Z'))).toBe(true);
        expect(shouldPrioritizeDashboardFasting(session, Date.parse('2026-04-12T12:00:00Z'))).toBe(true);
        expect(shouldPrioritizeDashboardFasting(session, Date.parse('2026-04-13T00:00:00Z'))).toBe(true);
    });

    it('does not prioritize cyclic eating days', () => {
        const session = { ...createSession(), planType: 'Cyclic' as const, occurrenceKind: 'EatDay' as const };
        expect(shouldPrioritizeDashboardFasting(session, Date.parse('2026-04-12T12:00:00Z'))).toBe(false);
    });
});

describe('segmented phase scale', () => {
    it('keeps hour intervals and shortens only the final partial interval on long fasts', () => {
        expect(buildFastingScale(SCALE_LIMIT).segments).toHaveLength(SCALE_LIMIT);
        const scale = buildFastingScale(TWO_DAYS + 1);
        expect(scale.step).toBe(2);
        expect(scale.segments.at(-1)).toEqual({ offset: TWO_DAYS, hours: 1 });
        expect(scale.segments.reduce((total, segment) => total + segment.hours, 0)).toBe(TWO_DAYS + 1);
    });
});

describe('DashboardFastingCardComponent', () => {
    let fixture: ComponentFixture<DashboardFastingCardComponent>;
    beforeEach(() => {
        fixture = createRenderedCard();
    });
    afterEach(() => {
        fixture.destroy();
        vi.useRealTimers();
    });
    it('renders live accessible progress and advances the elapsed timer', () => {
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('50');
        expect(host.textContent).toContain('12:00:00');
        vi.advanceTimersByTime(MS_PER_SECOND);
        fixture.detectChanges();
        expect(host.textContent).toContain('11:59:59');
        host.querySelector<HTMLButtonElement>('.dashboard-fasting-card__timer')?.click();
        fixture.detectChanges();
        expect(host.textContent).toContain('12:00:01');
        expect(host.querySelector('.dashboard-fasting-card__mark')?.textContent).toContain('DASHBOARD.FASTING_CARD.START');
    });
    it('freezes completed sessions at their recorded end', () => {
        fixture.componentRef.setInput('session', { ...createSession(), endedAtUtc: utcInstant('2026-04-12T06:00:00Z') });
        fixture.detectChanges();
        vi.advanceTimersByTime(MS_PER_SECOND);
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).querySelector('[role="progressbar"]')?.getAttribute('aria-valuetext')).toBe(
            '06:00:00',
        );
    });
    it('opens the plan inline and restores focus to its trigger on Escape', () => {
        const host = fixture.nativeElement as HTMLElement;
        const navigate = vi.fn();
        fixture.componentInstance.navigate.subscribe(navigate);
        openPlan(fixture);
        expect(host.querySelector('fd-fasting-plan')).not.toBeNull();
        expect(navigate).not.toHaveBeenCalled();
        host.querySelector('fd-fasting-plan')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        fixture.detectChanges();
        expect(host.querySelector('fd-fasting-plan')).toBeNull();
        expect(document.activeElement).toBe(host.querySelector('.dashboard-fasting-card__plan'));
    });
    it('does not describe fasting stages during a cyclic eating window', () => {
        fixture.componentRef.setInput('session', {
            ...createSession(),
            planType: 'Cyclic',
            occurrenceKind: 'EatDay',
            cyclicFastDays: 1,
            cyclicEatDays: 2,
            cyclicPhaseDayNumber: 1,
        });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('h3')?.textContent).toContain('FASTING.EATING_WINDOW');
        openPlan(fixture);
        expect(host.querySelectorAll('.dashboard-fasting-card__days li')).toHaveLength(CYCLE_LENGTH);
        expect(host.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
    });
    it('keeps an intermittent fast active and offers the fasting page past the target', () => {
        verifyPhaseTransitions(fixture);
    });
    it('preserves manual scrolling during updates to the same cycle day and centers the next day', () => {
        verifyCycleScrolling(fixture);
    });
    it('handles a missing session without invalid dates or progress', () => {
        fixture.componentRef.setInput('session', null);
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).textContent).not.toMatch(/NaN|Invalid Date/u);
    });
});

describe('Dashboard fasting card timing and older cyclic plans', () => {
    let fixture: ComponentFixture<DashboardFastingCardComponent>;
    beforeEach(() => {
        fixture = createRenderedCard();
    });
    afterEach(() => {
        fixture.destroy();
        vi.useRealTimers();
    });
    it('shows the break on the timer and keeps the original eating window in the cyclic plan', () => {
        const windowHours = 8;
        fixture.componentRef.setInput('timeZone', 'Europe/Moscow');
        fixture.componentRef.setInput('session', {
            ...createSession(),
            planType: 'Cyclic',
            occurrenceKind: 'EatDay',
            plannedDurationHours: windowHours,
        });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('h3')?.textContent).toContain('FASTING.PHASES.BREAK');
        expect(host.querySelector('.dashboard-fasting-card__timer')?.textContent).toContain('FASTING.PHASES.NEXT_DAY');
        expect(host.querySelector('.dashboard-fasting-card__clock')?.textContent).toContain('12:00:00');

        openPlan(fixture);
        const currentDay = host.querySelector('fd-fasting-plan [aria-current="step"]');
        expect(currentDay).toBeInstanceOf(HTMLLIElement);
        expect(currentDay?.textContent.replaceAll(/\s+/gu, ' ')).toContain('FASTING.REDESIGN.EAT_DAY_SHORT · 8 FASTING.HOURS');
        expect(currentDay?.querySelector('.stamp')?.textContent).toContain('03:00');
    });

    it('caps the displayed progress and labels overtime after an extended fast reaches its target', () => {
        fixture.componentRef.setInput('session', { ...createSession(), startedAtUtc: utcInstant('2026-04-11T12:00:00Z') });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const progress = host.querySelector('[role="progressbar"]');
        const stage = host.querySelector('.dashboard-fasting-card__timer');

        expect(progress?.getAttribute('aria-valuenow')).toBe('100');
        expect(progress?.getAttribute('aria-valuetext')).toBe('24:00:00');
        expect(stage?.textContent).not.toContain('DASHBOARD.FASTING_CARD.OVER');

        vi.advanceTimersByTime(MS_PER_SECOND);
        fixture.detectChanges();

        expect(progress?.getAttribute('aria-valuenow')).toBe('100');
        expect(progress?.getAttribute('aria-valuetext')).toBe('24:00:01');
        expect(stage?.textContent).toContain('DASHBOARD.FASTING_CARD.OVER');
        expect(host.querySelector('.dashboard-fasting-card__summary')?.textContent).toContain('DASHBOARD.FASTING_CARD.REACHED');
    });

    it('stays at zero until the browser clock catches up to the starting instant', () => {
        fixture.componentRef.setInput('session', { ...createSession(), startedAtUtc: utcInstant('2026-04-12T12:00:01Z') });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const progress = host.querySelector('[role="progressbar"]');

        expect(progress?.getAttribute('aria-valuenow')).toBe('0');
        expect(progress?.getAttribute('aria-valuetext')).toBe('00:00:00');

        vi.advanceTimersByTime(MS_PER_SECOND);
        fixture.detectChanges();
        expect(progress?.getAttribute('aria-valuetext')).toBe('00:00:00');

        vi.advanceTimersByTime(MS_PER_SECOND);
        fixture.detectChanges();
        expect(progress?.getAttribute('aria-valuetext')).toBe('00:00:01');
    });

    it.each([1, null])('shows both days when an older cyclic plan has no counts and phase number is %s', cyclicPhaseDayNumber => {
        fixture.componentRef.setInput('session', {
            ...createSession(),
            planType: 'Cyclic',
            occurrenceKind: 'FastDay',
            cyclicPhaseDayNumber,
            cyclicPhaseDayTotal: cyclicPhaseDayNumber,
        });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const cycle = host.querySelector('.dashboard-fasting-card__protocol');
        openPlan(fixture);
        const days = [...host.querySelectorAll('.dashboard-fasting-card__days li')];

        expect(cycle?.textContent).toContain('1:1');
        expect(days).toHaveLength(2);
        expect(requiredItem(days, 0).textContent).toContain('FASTING.REDESIGN.FAST_DAY_SHORT');
        expect(requiredItem(days, 0).getAttribute('aria-current')).toBe('step');
        expect(requiredItem(days, 1).textContent).toContain('FASTING.REDESIGN.EAT_DAY_SHORT');
        expect(requiredItem(days, 1).hasAttribute('aria-current')).toBe(false);
    });
});

it('keeps the day independent of the optional ratio in the timer and shows both in the plan', async () => {
    const fixture = createRenderedCard();
    onTestFinished(() => {
        fixture.destroy();
        vi.useRealTimers();
    });
    const translations = TestBed.inject(TranslateService);
    translations.setTranslation('en', { DASHBOARD: { FASTING_CARD: { CYCLE_DAY: 'Day {{day}}/{{total}}' } } });
    translations.setTranslation('ru', { DASHBOARD: { FASTING_CARD: { CYCLE_DAY: 'День {{day}}/{{total}}' } } });
    await firstValueFrom(translations.use('en'));
    fixture.componentRef.setInput('session', {
        ...createSession(),
        planType: 'Cyclic',
        occurrenceKind: 'EatDay',
        plannedDurationHours: 8,
        cyclicFastDays: 10,
        cyclicEatDays: 10,
        cyclicPhaseDayNumber: 9,
    });
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const protocol = requiredItem(host.querySelectorAll('.dashboard-fasting-card__protocol'), 0);
    expect(protocol.firstElementChild?.textContent.trim()).toBe('10:10 ·');
    expect(protocol.lastElementChild?.textContent).toBe('Day 19/20');

    await firstValueFrom(translations.use('ru'));
    fixture.detectChanges();
    expect(protocol.lastElementChild?.textContent).toBe('День 19/20');
    openPlan(fixture);
    expect(host.querySelector('fd-fasting-plan p')?.textContent).toContain('10:10 · День 19/20');
});

it('uses the profile zone for the clock, panorama and plan across a DST boundary', () => {
    const fixture = createRenderedCard();
    onTestFinished(() => {
        fixture.destroy();
        vi.useRealTimers();
    });
    const start = '2026-03-08T05:30:00Z';
    vi.setSystemTime(new Date(start));
    fixture.componentRef.setInput('timeZone', 'America/New_York');
    fixture.componentRef.setInput('session', { ...createSession(), startedAtUtc: utcInstant(start) });
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const labels = host.querySelector('.dashboard-fasting-card__labels')?.textContent;
    expect(labels).toContain('00:30');
    expect(labels).toContain('01:30');
    expect(host.querySelector<HTMLElement>('fd-fasting-panorama')?.style.getPropertyValue('--sun')).toBe('0');
    openPlan(fixture);
    const steps = host.querySelectorAll('.stamp');
    expect(requiredItem(steps, 0).textContent).toContain('00:30');
    expect(requiredItem(steps, 2).textContent).toContain('01:30');
});

describe('dashboard fasting timeline', () => {
    it('labels the local start and end across a change of year and preserves elapsed hours across DST', () => {
        const fixture = createRenderedCard();
        onTestFinished(() => {
            fixture.destroy();
            vi.useRealTimers();
        });
        const start = new Date('2026-12-31T23:30:00');
        vi.setSystemTime(start);
        fixture.componentRef.setInput('session', {
            ...createSession(),
            startedAtUtc: utcInstant(start.toISOString()),
            plannedDurationHours: TWELVE_HOURS,
        });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const labels = host.querySelector('.dashboard-fasting-card__labels')?.textContent;
        expect(labels).toContain('31 Dec');
        expect(labels).toContain('23:30');
        expect(labels).toContain('1 Jan');
        expect(labels).toContain('11:30');
        expect(host.querySelector('.dashboard-fasting-card__mark')?.textContent).toContain('DASHBOARD.FASTING_CARD.TOMORROW');
        const beforeDst = new Date('2026-03-08T01:30:00');
        const afterDst = new Date(beforeDst.getTime() + HOURS_PER_DAY * MS_PER_HOUR);
        const axis = buildFastingTimeline({ ...createSession(), startedAtUtc: utcInstant(beforeDst.toISOString()) }, 0);
        expect(axis.end?.toISOString()).toBe(afterDst.toISOString());
    });

    it('anchors the scale to the occurrence for the whole fast, including after duration changes', () => {
        const session = {
            ...createSession(),
            planType: 'Intermittent' as const,
            initialPlannedDurationHours: 16,
            plannedDurationHours: 16,
        };
        const fasting = buildFastingTimeline(session, TWELVE_HOURS * MS_PER_HOUR);
        expect(fasting.position).toBe(THREE_QUARTERS);
        expect(fasting.eating).toBe(false);
        const overdue = buildFastingTimeline(session, EIGHTEEN_HOURS * MS_PER_HOUR);
        expect(overdue.position).toBe(FULL);
        expect(overdue.eating).toBe(false);
        expect(overdue.remainingMs).toBe((session.plannedDurationHours - EIGHTEEN_HOURS) * MS_PER_HOUR);
        const nextDay = buildFastingTimeline(session, THIRTY_HOURS * MS_PER_HOUR);
        expect(nextDay.position).toBe(FULL);
        expect(nextDay.start?.toISOString()).toBe('2026-04-12T00:00:00.000Z');
        const changed = buildFastingTimeline({ ...session, plannedDurationHours: EIGHTEEN_HOURS }, TWELVE_HOURS * MS_PER_HOUR);
        expect(changed.end?.toISOString()).toBe('2026-04-12T18:00:00.000Z');
    });
    it('caps overtime at the end instead of wrapping an extended fast', () => {
        expect(buildFastingTimeline(createSession(), TWO_DAYS * MS_PER_HOUR).position).toBe(FULL);
    });
    it('omits calendar labels when the start timestamp cannot be read', () => {
        const session = { ...createSession(), startedAtUtc: utcInstant('') };

        const timeline = buildFastingTimeline(session, TWELVE_HOURS * MS_PER_HOUR);

        expect(timeline.position).toBe(HALF);
        expect(timeline.start).toBeNull();
        expect(timeline.end).toBeNull();
    });
    it('follows server fast: eat day ordering for both phases', () => {
        const session = { ...createSession(), planType: 'Cyclic' as const, cyclicFastDays: 2, cyclicEatDays: 1, cyclicPhaseDayNumber: 2 };
        expect(buildFastingCycle(session).find(day => day.current)?.day).toBe(2);
        expect(buildFastingCycle({ ...session, occurrenceKind: 'EatDay', cyclicPhaseDayNumber: 1 }).find(day => day.current)?.day).toBe(
            CYCLE_LENGTH,
        );
    });
});

it('translates the existing past-target state without resetting the running dashboard timer', async () => {
    const fixture = createRenderedCard();
    onTestFinished(() => {
        fixture.destroy();
        vi.useRealTimers();
    });
    const translations = TestBed.inject(TranslateService);
    translations.setTranslation('en', { DASHBOARD: { FASTING_CARD: { OVER: 'Past target' } } });
    translations.setTranslation('ru', { DASHBOARD: { FASTING_CARD: { OVER: 'Сверх цели' } } });
    await firstValueFrom(translations.use('en'));
    fixture.componentRef.setInput('session', { ...createSession(), startedAtUtc: utcInstant('2026-04-10T00:00:00Z') });
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const timer = host.querySelector('.dashboard-fasting-card__timer');
    const progress = host.querySelector('[role="progressbar"]');
    expect(timer?.textContent).toContain('Past target');
    expect(timer?.textContent).toContain('+36:00:00');
    expect(progress?.getAttribute('aria-valuetext')).toBe('60:00:00');
    await firstValueFrom(translations.use('ru'));
    fixture.detectChanges();
    expect(timer?.textContent).toContain('Сверх цели');
    expect(progress?.getAttribute('aria-valuetext')).toBe('60:00:00');
});

function openPlan(fixture: ComponentFixture<DashboardFastingCardComponent>): void {
    const host = fixture.nativeElement as HTMLElement;
    host.querySelector<HTMLButtonElement>('.dashboard-fasting-card__plan')?.click();
    fixture.detectChanges();
}

function createRenderedCard(): ComponentFixture<DashboardFastingCardComponent> {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-12T12:00:00Z'));
    TestBed.configureTestingModule({
        imports: [DashboardFastingCardComponent],
        providers: [provideTranslateTesting(), { provide: FASTING_CHECK_IN_ACTIONS, useValue: { save: vi.fn() } }],
    });
    const fixture = TestBed.createComponent(DashboardFastingCardComponent);
    fixture.componentRef.setInput('session', createSession());
    fixture.detectChanges();
    return fixture;
}

it('marks an expired cyclic break as ready with its actual end date in the profile time zone', () => {
    const fixture = createRenderedCard();
    onTestFinished(() => {
        fixture.destroy();
        vi.useRealTimers();
    });
    fixture.componentRef.setInput('timeZone', 'UTC');
    fixture.componentRef.setInput('session', {
        ...createSession(),
        planType: 'Cyclic',
        occurrenceKind: 'EatDay',
        startedAtUtc: utcInstant('2026-04-10T13:00:00Z'),
        plannedDurationHours: 8,
    });
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.dashboard-fasting-card__timer')?.textContent).toContain('FASTING.PHASES.DAY_READY');
    expect(host.querySelector('.dashboard-fasting-card__mark')?.textContent).toContain('DASHBOARD.FASTING_CARD.YESTERDAY');
    expect(host.querySelector('.dashboard-fasting-card__clock')?.textContent).toContain('00:00:00');
});

function createSession(): FastingSession {
    return {
        id: entityId<'fasting-session'>('session-1'),
        startedAtUtc: utcInstant('2026-04-12T00:00:00Z'),
        endedAtUtc: null,
        initialPlannedDurationHours: HOURS_PER_DAY,
        addedDurationHours: 0,
        durationRevision: 0,
        plannedDurationHours: HOURS_PER_DAY,
        protocol: 'Fast24',
        planType: 'Extended',
        occurrenceKind: 'FastingWindow',
        cyclicFastDays: null,
        cyclicEatDays: null,
        cyclicEatDayFastHours: null,
        cyclicEatDayEatingWindowHours: null,
        cyclicPhaseDayNumber: null,
        cyclicPhaseDayTotal: null,
        isCompleted: false,
        status: 'Active',
        notes: null,
        checkInAtUtc: null,
        hungerLevel: null,
        energyLevel: null,
        moodLevel: null,
        symptoms: [],
        checkInNotes: null,
        checkIns: [],
    };
}

function verifyCycleScrolling(fixture: ComponentFixture<DashboardFastingCardComponent>): void {
    const initial: FastingSession = {
        ...createSession(),
        planType: 'Cyclic',
        protocol: 'Cyclic',
        occurrenceKind: 'FastDay',
        cyclicFastDays: 4,
        cyclicEatDays: 2,
        cyclicPhaseDayNumber: 1,
    };
    fixture.componentRef.setInput('session', initial);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    openPlan(fixture);
    const cycleList = host.querySelector<HTMLOListElement>('.dashboard-fasting-card__days');
    if (cycleList === null) {
        throw new Error('The current fasting cycle is missing');
    }

    const viewportHeight = 160;
    const dayHeight = 80;
    const manualScroll = 24;
    const centeredFourthDayScroll = 200;
    const centeredFifthDayScroll = 280;
    Object.defineProperty(cycleList, 'clientHeight', { value: viewportHeight });
    vi.spyOn(cycleList, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, dayHeight, viewportHeight));
    const days = [...cycleList.querySelectorAll('li')];
    for (const [index, day] of days.entries()) {
        vi.spyOn(day, 'getBoundingClientRect').mockImplementation(
            () => new DOMRect(0, index * dayHeight - cycleList.scrollTop, dayHeight, dayHeight),
        );
    }

    expect(cycleList.querySelector('[aria-current="step"]')).toBe(days[0]);
    cycleList.scrollTop = manualScroll;
    fixture.componentRef.setInput('session', { ...initial, notes: 'Updated check-in notes' });
    fixture.detectChanges();
    expect(cycleList.scrollTop).toBe(manualScroll);

    fixture.componentRef.setInput('session', { ...initial, cyclicPhaseDayNumber: 4 });
    fixture.detectChanges();
    expect(host.querySelector('.dashboard-fasting-card__days')).toBe(cycleList);
    expect(cycleList.querySelector('[aria-current="step"]')).toBe(days[3]);
    expect(cycleList.scrollTop).toBe(centeredFourthDayScroll);

    fixture.componentRef.setInput('session', { ...initial, occurrenceKind: 'EatDay' });
    fixture.detectChanges();
    expect(cycleList.querySelector('[aria-current="step"]')).toBe(days[4]);
    expect(cycleList.scrollTop).toBe(centeredFifthDayScroll);
    // A pending recenter may run between removing old rows and attaching the next plan.
    const missingRow = vi.spyOn(cycleList.children, 'item').mockReturnValueOnce(null);
    fixture.componentRef.setInput('session', initial);
    fixture.detectChanges();
    expect(cycleList.scrollTop).toBe(centeredFifthDayScroll);
    missingRow.mockRestore();
}

function verifyPhaseTransitions(fixture: ComponentFixture<DashboardFastingCardComponent>): void {
    fixture.componentRef.setInput('session', {
        ...createSession(),
        planType: 'Intermittent',
        initialPlannedDurationHours: 16,
        plannedDurationHours: 16,
    });
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const progress = (): string | null | undefined => host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuetext');
    const remaining = (): string | null | undefined => host.querySelector('.dashboard-fasting-card__clock')?.textContent;
    const moveTo = (iso: string): void => {
        vi.setSystemTime(new Date(new Date(iso).getTime() - MS_PER_SECOND));
        vi.advanceTimersByTime(MS_PER_SECOND);
        fixture.detectChanges();
    };
    moveTo('2026-04-12T15:59:59Z');
    expect(progress()).toBe('15:59:59');
    expect(remaining()).toBe('00:00:01');
    moveTo('2026-04-12T16:00:00Z');
    expect(progress()).toBe('16:00:00');
    expect(remaining()).toBe('00:00:00');
    moveTo('2026-04-12T17:00:00Z');
    expect(progress()).toBe('17:00:00');
    expect(remaining()).toBe('+01:00:00');
    const navigate = vi.fn();
    fixture.componentInstance.navigate.subscribe(navigate);
    host.querySelector<HTMLButtonElement>('.dashboard-fasting-card__open')?.click();
    expect(navigate).toHaveBeenCalledOnce();
    moveTo('2026-04-13T00:00:00Z');
    expect(progress()).toBe('24:00:00');
    expect(remaining()).toBe('+08:00:00');
    expect(host.querySelector('h3')?.textContent).not.toContain('FASTING.EATING_WINDOW');
}

describe('Fasting card panel transitions', () => {
    let fixture: ComponentFixture<DashboardFastingCardComponent>;
    beforeEach(() => {
        fixture = createRenderedCard();
    });
    afterEach(() => {
        fixture.destroy();
        vi.useRealTimers();
    });

    it('keeps the target before the current time in the plan once the fast is overdue', () => {
        fixture.componentRef.setInput('session', { ...createSession(), startedAtUtc: utcInstant('2026-04-06T12:00:00Z') });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const timer = requiredItem(host.querySelectorAll<HTMLButtonElement>('.dashboard-fasting-card__timer'), 0);
        expect(timer.textContent).toContain('DASHBOARD.FASTING_CARD.OVER');
        timer.click();
        fixture.detectChanges();
        expect(timer.getAttribute('aria-label')).toContain('DASHBOARD.FASTING_CARD.SHOW_OVERTIME');
        expect(host.querySelector('.dashboard-fasting-card__mark')?.textContent).toContain('DASHBOARD.FASTING_CARD.DATE_AT');
        openPlan(fixture);
        const steps = host.querySelectorAll('li');
        expect(requiredItem(steps, 1).textContent).toContain('DASHBOARD.FASTING_CARD.TARGET');
        expect(requiredItem(steps, 2).getAttribute('aria-current')).toBe('step');
    });

    it('restores focus to the recorded check-in button and drops a malformed timestamp', () => {
        fixture.componentRef.setInput('session', { ...createSession(), checkInAtUtc: utcInstant('2026-04-12T09:00:00Z') });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const trigger = requiredItem(host.querySelectorAll<HTMLButtonElement>('.dashboard-fasting-card__check-in'), 0);
        expect(trigger.textContent).toContain('DASHBOARD.FASTING_CARD.RECORDED');
        trigger.click();
        fixture.detectChanges();
        requiredItem(host.querySelectorAll('fd-fasting-quick-check'), 0).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        fixture.detectChanges();
        expect(document.activeElement).toBe(host.querySelector('.dashboard-fasting-card__check-in'));
        fixture.componentRef.setInput('session', { ...createSession(), checkInAtUtc: utcInstant('invalid') });
        fixture.detectChanges();
        expect(host.textContent).not.toContain('DASHBOARD.FASTING_CARD.RECORDED');
    });
    it('distinguishes the current fast from its expired goal in the plan and omits unreadable dates', () => {
        const session = {
            ...createSession(),
            planType: 'Intermittent',
            initialPlannedDurationHours: 16,
            plannedDurationHours: 16,
            startedAtUtc: utcInstant('2026-04-11T18:00:00Z'),
        };
        fixture.componentRef.setInput('session', session);
        fixture.detectChanges();
        openPlan(fixture);
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('li[aria-current="step"]')?.textContent).toContain('DASHBOARD.FASTING_CARD.NOW');
        expect(host.querySelector('li .stamp')?.textContent).toMatch(/\d\d:\d\d/u);
        fixture.componentRef.setInput('session', { ...session, startedAtUtc: utcInstant('bad') });
        fixture.detectChanges();
        expect(host.querySelector('li .stamp')?.textContent).not.toMatch(/\d\d:\d\d/u);
    });
});

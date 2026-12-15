import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { HOURS_PER_DAY, MS_PER_HOUR, MS_PER_SECOND } from '../../../../shared/lib/time.constants';
import type { FastingSession } from '../../../../shared/models/fasting.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { shouldPrioritizeDashboardFasting } from '../../lib/dashboard-fasting-priority';
import { DashboardFastingCardComponent } from './dashboard-fasting-card';
import { buildDashboardFastingCycle, buildDashboardFastingDayTicks, buildDashboardFastingTimeline } from './dashboard-fasting-timeline';

const CYCLE_LENGTH = 3;
const TWELVE_HOURS = 12;
const EIGHTEEN_HOURS = 18;
const THIRTY_HOURS = 30;
const TWO_DAYS = 48;
const QUARTER = 25;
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

    it('distinguishes intermittent fasting from eating, including the next cycle', () => {
        const session = { ...createSession(), planType: 'Intermittent' as const, initialPlannedDurationHours: TWELVE_HOURS };
        expect(shouldPrioritizeDashboardFasting(session, Date.parse('2026-04-12T11:59:59Z'))).toBe(true);
        expect(shouldPrioritizeDashboardFasting(session, Date.parse('2026-04-12T12:00:00Z'))).toBe(false);
        expect(shouldPrioritizeDashboardFasting(session, Date.parse('2026-04-13T00:00:00Z'))).toBe(true);
    });

    it('does not prioritize cyclic eating days', () => {
        const session = { ...createSession(), planType: 'Cyclic' as const, occurrenceKind: 'EatDay' as const };
        expect(shouldPrioritizeDashboardFasting(session, Date.parse('2026-04-12T12:00:00Z'))).toBe(false);
    });
});

describe('extended fasting day ticks', () => {
    it('uses local midnight and omits dates too close to either endpoint', () => {
        const axis = buildDashboardFastingTimeline(createSession(), 0);
        axis.intermittent = false;
        axis.start = new Date('2026-09-17T23:13:00');
        axis.end = new Date('2026-09-19T11:13:00');
        const ticks = buildDashboardFastingDayTicks(axis);
        expect(ticks.map(tick => tick.date)).toEqual([new Date('2026-09-19T00:00:00')]);
    });

    it('does not add day ticks to a one-day interval or an intermittent cycle', () => {
        const axis = buildDashboardFastingTimeline(createSession(), 0);
        expect(buildDashboardFastingDayTicks(axis)).toEqual([]);
        axis.intermittent = false;
        axis.start = new Date('2026-09-17T12:00:00');
        axis.end = new Date('2026-09-18T12:00:00');
        expect(buildDashboardFastingDayTicks(axis)).toEqual([]);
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
        expect(host.textContent).toContain('12:00:01');
    });
    it('freezes completed sessions at their recorded end', () => {
        fixture.componentRef.setInput('session', { ...createSession(), endedAtUtc: utcInstant('2026-04-12T06:00:00Z') });
        fixture.detectChanges();
        vi.advanceTimersByTime(MS_PER_SECOND);
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('06:00:00');
    });
    it('labels both local midnights at their positions on an extended two-day fast', () => {
        const session: FastingSession = {
            ...createSession(),
            startedAtUtc: utcInstant(new Date('2026-04-11T12:00:00').toISOString()),
            addedDurationHours: HOURS_PER_DAY,
            plannedDurationHours: TWO_DAYS,
        };
        fixture.componentRef.setInput('session', session);
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        const ticks = host.querySelectorAll<HTMLElement>('.dashboard-fasting-card__day-tick');
        expect(Array.from(ticks, tick => ({ label: tick.textContent.trim(), left: tick.style.left }))).toEqual([
            { label: 'Apr 12', left: '25%' },
            { label: 'Apr 13', left: '75%' },
        ]);

        fixture.componentRef.setInput('session', createSession());
        fixture.detectChanges();
        expect(host.querySelector('.dashboard-fasting-card__day-tick')).toBeNull();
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
        expect(host.querySelector('.dashboard-fasting-card__stage')?.textContent).toContain('FASTING.EATING_WINDOW');
        expect(host.querySelectorAll('.dashboard-fasting-card__days li')).toHaveLength(CYCLE_LENGTH);
        expect(host.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
    });
    it('preserves the fasting segment through eating and resets only at the next cycle', () => {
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
    it('caps the displayed progress and labels overtime after an extended fast reaches its target', () => {
        fixture.componentRef.setInput('session', { ...createSession(), startedAtUtc: utcInstant('2026-04-11T12:00:00Z') });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const progress = host.querySelector('[role="progressbar"]');
        const stage = host.querySelector('.dashboard-fasting-card__stage');

        expect(progress?.getAttribute('aria-valuenow')).toBe('100');
        expect(progress?.getAttribute('aria-valuetext')).toBe('24:00:00');
        expect(stage?.textContent).not.toContain('FASTING.REDESIGN.PAST_TARGET');

        vi.advanceTimersByTime(MS_PER_SECOND);
        fixture.detectChanges();

        expect(progress?.getAttribute('aria-valuenow')).toBe('100');
        expect(progress?.getAttribute('aria-valuetext')).toBe('24:00:01');
        expect(stage?.textContent).toContain('FASTING.REDESIGN.PAST_TARGET');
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
        const cycle = host.querySelector('.dashboard-fasting-card__cycle');
        const days = [...host.querySelectorAll('.dashboard-fasting-card__days li')];

        expect(cycle?.textContent).toContain('1:1');
        expect(days).toHaveLength(2);
        expect(requiredItem(days, 0).textContent).toContain('FASTING.REDESIGN.FAST_DAY_SHORT');
        expect(requiredItem(days, 0).getAttribute('aria-current')).toBe('step');
        expect(requiredItem(days, 1).textContent).toContain('FASTING.REDESIGN.EAT_DAY_SHORT');
        expect(requiredItem(days, 1).hasAttribute('aria-current')).toBe(false);
    });
});

describe('dashboard fasting timeline', () => {
    it('keeps the 24-hour position distinct from current-phase progress', () => {
        const session = {
            ...createSession(),
            planType: 'Intermittent' as const,
            initialPlannedDurationHours: 16,
            plannedDurationHours: 16,
        };
        const fasting = buildDashboardFastingTimeline(session, TWELVE_HOURS * MS_PER_HOUR);
        expect(fasting.position).toBe(HALF);
        expect(fasting.eating).toBe(false);
        const eating = buildDashboardFastingTimeline(session, EIGHTEEN_HOURS * MS_PER_HOUR);
        expect(eating.position).toBe(THREE_QUARTERS);
        expect(eating.eating).toBe(true);
        const nextDay = buildDashboardFastingTimeline(session, THIRTY_HOURS * MS_PER_HOUR);
        expect(nextDay.position).toBe(QUARTER);
        expect(nextDay.start?.toISOString()).toBe('2026-04-13T00:00:00.000Z');
    });
    it('caps overtime at the end instead of wrapping an extended fast', () => {
        expect(buildDashboardFastingTimeline(createSession(), TWO_DAYS * MS_PER_HOUR).position).toBe(FULL);
    });
    it('omits calendar labels when the start timestamp cannot be read', () => {
        const session = { ...createSession(), startedAtUtc: utcInstant('') };

        const timeline = buildDashboardFastingTimeline(session, TWELVE_HOURS * MS_PER_HOUR);

        expect(timeline.position).toBe(HALF);
        expect(timeline.start).toBeNull();
        expect(timeline.boundaryDate).toBeNull();
        expect(timeline.end).toBeNull();
        expect(timeline.current).toBeNull();
    });
    it('follows server fast: eat day ordering for both phases', () => {
        const session = { ...createSession(), planType: 'Cyclic' as const, cyclicFastDays: 2, cyclicEatDays: 1, cyclicPhaseDayNumber: 2 };
        expect(buildDashboardFastingCycle(session).find(day => day.current)?.day).toBe(2);
        expect(
            buildDashboardFastingCycle({ ...session, occurrenceKind: 'EatDay', cyclicPhaseDayNumber: 1 }).find(day => day.current)?.day,
        ).toBe(CYCLE_LENGTH);
    });
});

it('translates the existing past-target state without resetting the running dashboard timer', async () => {
    const fixture = createRenderedCard();
    onTestFinished(() => {
        fixture.destroy();
        vi.useRealTimers();
    });
    const translations = TestBed.inject(TranslateService);
    translations.setTranslation('en', { FASTING: { REDESIGN: { PAST_TARGET: 'Past target', PHASE_PROGRESS: 'Progress {{ percent }}%' } } });
    translations.setTranslation('ru', {
        FASTING: { REDESIGN: { PAST_TARGET: 'Цель уже достигнута', PHASE_PROGRESS: 'Прогресс {{ percent }}%' } },
    });
    await firstValueFrom(translations.use('en'));
    fixture.componentRef.setInput('session', { ...createSession(), startedAtUtc: utcInstant('2026-04-10T00:00:00Z') });
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const stage = host.querySelector('.dashboard-fasting-card__stage');
    const progress = host.querySelector('[role="progressbar"]');
    expect(stage?.textContent).toContain('Past target');
    expect(host.querySelector('.dashboard-fasting-card__timer')?.textContent).toContain('Progress 100%');
    expect(progress?.getAttribute('aria-valuetext')).toBe('60:00:00');

    await firstValueFrom(translations.use('ru'));
    fixture.detectChanges();

    expect(stage?.textContent).toContain('Цель уже достигнута');
    expect(host.querySelector('.dashboard-fasting-card__timer')?.textContent).toContain('Прогресс 100%');
    expect(progress?.getAttribute('aria-valuetext')).toBe('60:00:00');
});

function createRenderedCard(): ComponentFixture<DashboardFastingCardComponent> {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-12T12:00:00Z'));
    TestBed.configureTestingModule({
        imports: [DashboardFastingCardComponent],
        providers: [provideTranslateTesting()],
    });
    const fixture = TestBed.createComponent(DashboardFastingCardComponent);
    fixture.componentRef.setInput('session', createSession());
    fixture.detectChanges();
    return fixture;
}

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
    const cycleList = host.querySelector<HTMLOListElement>('.dashboard-fasting-card__days');
    if (cycleList === null) {
        throw new Error('The current fasting cycle is missing');
    }

    const viewportWidth = 160;
    const dayWidth = 80;
    const manualScroll = 24;
    const centeredFourthDayScroll = 200;
    const centeredFifthDayScroll = 280;
    Object.defineProperty(cycleList, 'clientWidth', { value: viewportWidth });
    vi.spyOn(cycleList, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, viewportWidth, dayWidth));
    const days = [...cycleList.querySelectorAll('li')];
    for (const [index, day] of days.entries()) {
        vi.spyOn(day, 'getBoundingClientRect').mockImplementation(
            () => new DOMRect(index * dayWidth - cycleList.scrollLeft, 0, dayWidth, dayWidth),
        );
    }

    expect(cycleList.querySelector('[aria-current="step"]')).toBe(days[0]);
    cycleList.scrollLeft = manualScroll;
    fixture.componentRef.setInput('session', { ...initial, notes: 'Updated check-in notes' });
    fixture.detectChanges();
    expect(cycleList.scrollLeft).toBe(manualScroll);

    fixture.componentRef.setInput('session', { ...initial, cyclicPhaseDayNumber: 4 });
    fixture.detectChanges();
    expect(host.querySelector('.dashboard-fasting-card__days')).toBe(cycleList);
    expect(cycleList.querySelector('[aria-current="step"]')).toBe(days[3]);
    expect(cycleList.scrollLeft).toBe(centeredFourthDayScroll);

    fixture.componentRef.setInput('session', { ...initial, occurrenceKind: 'EatDay' });
    fixture.detectChanges();
    expect(cycleList.querySelector('[aria-current="step"]')).toBe(days[4]);
    expect(cycleList.scrollLeft).toBe(centeredFifthDayScroll);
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
    const fast = (): number => Number.parseFloat(host.querySelector<HTMLElement>('.dashboard-fasting-card__fill')?.style.width ?? '0');
    const eat = (): number =>
        Number.parseFloat(host.querySelector<HTMLElement>('.dashboard-fasting-card__eating-fill')?.style.width ?? '0');
    const moveTo = (iso: string): void => {
        vi.setSystemTime(new Date(new Date(iso).getTime() - MS_PER_SECOND));
        vi.advanceTimersByTime(MS_PER_SECOND);
        fixture.detectChanges();
    };
    moveTo('2026-04-12T15:59:59Z');
    const before = fast();
    expect(eat()).toBe(0);
    moveTo('2026-04-12T16:00:00Z');
    const boundary = fast();
    expect(boundary).toBeGreaterThan(before);
    expect(eat()).toBe(0);
    expect(host.querySelector('.dashboard-fasting-card__stage')?.textContent).toContain('FASTING.EATING_WINDOW');
    moveTo('2026-04-12T18:00:00Z');
    expect(fast()).toBe(boundary);
    expect(eat()).toBeGreaterThan(0);
    expect(host.querySelector('.dashboard-fasting-card__elapsed')?.textContent).toBe('02:00:00');
    moveTo('2026-04-13T00:00:00Z');
    expect(fast()).toBe(0);
    expect(eat()).toBe(0);
    expect(host.querySelector('.dashboard-fasting-card__elapsed')?.textContent).toBe('00:00:00');
    expect(host.querySelector('.dashboard-fasting-card__stage')?.textContent).not.toContain('FASTING.EATING_WINDOW');
}

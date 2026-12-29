import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { FastingSession } from '../../../../shared/models/fasting.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { cycleAdvance } from '../../lib/fasting-cycle-action';
import type { FastingProtocolPreview } from '../../lib/fasting-page.types';
import { FastingRedesignHistoryComponent } from './fasting-redesign-history';
import { FastingRedesignPreviewComponent } from './fasting-redesign-preview';

const INTERMITTENT_HOURS = 16;
const SELECTED_INTERMITTENT_PROTOCOL = { mode: 'intermittent', durationHours: INTERMITTENT_HOURS } satisfies FastingProtocolPreview;
const TEST_PROGRESS_PERCENT = 6.25;
const TUESDAY_AFTERNOON = '2026-08-11T18:00:00';
const TUESDAY_LOCAL_DAY = { provide: CurrentLocalDayService, useValue: { today: (): Date => new Date(TUESDAY_AFTERNOON) } };
const TUESDAY_MORNING_START = '2026-08-11T09:00:00';
const TUESDAY_MORNING_END = '2026-08-11T10:00:00';
const TUESDAY_MIDDAY_START = '2026-08-11T11:00:00';
const TUESDAY_MIDDAY_END = '2026-08-11T12:00:00';
const TUESDAY_AFTERNOON_START = '2026-08-11T13:00:00';
const TUESDAY_AFTERNOON_END = '2026-08-11T14:00:00';
const EXPECTED_TUESDAY_PROGRESS = TEST_PROGRESS_PERCENT;

// eslint-disable-next-line max-lines-per-function -- protocol and weekly-calendar scenarios share the same required-input setup.
describe('FastingRedesignPreviewComponent', () => {
    let fixture: ComponentFixture<FastingRedesignPreviewComponent>;
    let component: FastingRedesignPreviewComponent;
    let translate: TranslateService;
    let hoursLabel: string;

    beforeEach(async () => {
        hoursLabel = 'ч';
        await TestBed.configureTestingModule({
            imports: [FastingRedesignPreviewComponent],
            providers: [TUESDAY_LOCAL_DAY, provideTranslateTesting()],
        }).compileComponents();

        translate = TestBed.inject(TranslateService);
        translate.setTranslation('ru', { FASTING: { HOURS: hoursLabel, REDESIGN: { SESSIONS_COUNT: 'Сессий: {{count}}' } } });
        translate.setTranslation('en', { FASTING: { HOURS: 'h', REDESIGN: { SESSIONS_COUNT: 'Sessions: {{count}}' } } });
        translate.use('ru');
        fixture = TestBed.createComponent(FastingRedesignPreviewComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('stats', null);
        fixture.componentRef.setInput('history', []);
        fixture.componentRef.setInput('elapsedFormatted', '01:00:00');
        fixture.componentRef.setInput('remainingFormatted', '15:00:00');
        fixture.componentRef.setInput('progressPercent', TEST_PROGRESS_PERCENT);
        fixture.componentRef.setInput('now', new Date('2026-08-11T16:00:00Z'));
        fixture.componentRef.setInput('selectedProtocol', SELECTED_INTERMITTENT_PROTOCOL);
    });

    it('switches elapsed and remaining time without changing the active phase', () => {
        fixture.componentRef.setInput('session', createSession());
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const clock = requiredItem(root.querySelectorAll<HTMLButtonElement>('fd-fasting-heading button'), 0);
        expect(clock.getAttribute('aria-label')).toContain('15:00:00');
        expect(component['stageView']()).not.toBeNull();
        clock.click();
        fixture.detectChanges();
        expect(clock.getAttribute('aria-label')).toContain('FASTING.REDESIGN.ELAPSED 01:00:00');
        expect(root.querySelector('[role="progressbar"]')?.getAttribute('aria-label')).toBe('FASTING.FASTING_WINDOW');
    });

    it('offers the next cycle day once its break has elapsed, without advancing automatically', () => {
        fixture.componentRef.setInput(
            'session',
            createSession({
                planType: 'Cyclic',
                occurrenceKind: 'EatDay',
                plannedDurationHours: 8,
                startedAtUtc: utcInstant('2026-08-10T15:00:00Z'),
            }),
        );
        fixture.componentRef.setInput('now', new Date('2026-08-11T14:59:59Z'));
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const clock = requiredItem(root.querySelectorAll<HTMLButtonElement>('fd-fasting-heading button'), 0);
        expect(clock.getAttribute('aria-label')).toContain('FASTING.PHASES.NEXT_DAY 00:00:01');
        fixture.componentRef.setInput('now', new Date('2026-08-11T15:00:00Z'));
        fixture.detectChanges();
        expect(clock.getAttribute('aria-label')).toContain('FASTING.PHASES.DAY_READY 00:00:00');
    });

    it('resets active labels and omits the intermediate time on a very short daily schedule', () => {
        fixture.componentRef.setInput('session', createSession({ plannedDurationHours: 24 }));
        expect(component['plannedFood']()).toBeNull();
        fixture.componentRef.setInput('session', null);
        fixture.componentRef.setInput('selectedProtocol', { mode: 'intermittent', durationHours: 1 });
        fixture.detectChanges();
        expect(component['managementLabelKey']()).toBe('FASTING.END_FAST');
        expect(component['wellbeing']()).toEqual({ key: 'FASTING.REDESIGN.SESSION_DETAILS_TITLE', params: {} });
        expect(component['schedule']().middle).toBeNull();
    });

    it('uses server counts for every reported day and shows food days from history', () => {
        fixture.componentRef.setInput('session', null);
        fixture.componentRef.setInput('history', [
            createSession({
                status: 'Interrupted',
                occurrenceKind: 'EatingWindow',
                startedAtUtc: utcInstant(new Date(TUESDAY_MORNING_START).toISOString()),
                endedAtUtc: utcInstant(new Date(TUESDAY_MORNING_END).toISOString()),
            }),
        ]);
        fixture.componentRef.setInput('week', [
            { date: '2026-08-10', sessionCount: 2, completedCount: 1, withCheckInCount: 1, durationHours: 14 },
            { date: '2026-08-11', sessionCount: 0, completedCount: 0, withCheckInCount: 0, durationHours: 0 },
        ]);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const days = root.querySelectorAll<HTMLElement>('.fasting-redesign__day-ring');
        expect(requiredItem(days, 0).style.getPropertyValue('--fd-fasting-day-progress')).toBe('50%');
        expect(requiredItem(days, 1).style.getPropertyValue('--fd-fasting-day-progress')).toBe('0%');
        expect(requiredItem(days, 1).getAttribute('aria-label')).toBe('FASTING.EAT_DAY');
        expect(root.querySelector('.summary strong')?.textContent.trim()).toBe('2');
    });

    it('flags an overdue active session without presenting a further fasting stage', () => {
        fixture.componentRef.setInput('session', createSession({ startedAtUtc: utcInstant('2026-08-01T15:00:00Z') }));
        expect(component['isPastTarget']()).toBe(true);
        expect(component['stageView']()).toBeNull();
        expect(component['plannedFood']()).toBeNull();
        fixture.componentRef.setInput('session', createSession({ endedAtUtc: utcInstant('2026-08-11T16:00:00Z') }));
        expect(component['isPastTarget']()).toBe(false);
    });

    it('keeps the daily projection tied to the active fast and shows the pending weekly summary', () => {
        fixture.componentRef.setInput('session', createSession());
        fixture.componentRef.setInput('selectedProtocol', { mode: 'extended', durationHours: 24 });
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('.week-empty')?.textContent).toContain('FASTING.REDESIGN.WEEK_PENDING');
        expect(root.querySelector('.empty-history')).toBeNull();
        fixture.componentRef.setInput('timeZone', 'Europe/Moscow');
        expect(component['plannedFood']()).toEqual({ hours: 8, until: '18:00' });
    });

    it('separates an empty week from a completely empty history', () => {
        fixture.componentRef.setInput('session', null);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('.week-empty')?.textContent).toContain('FASTING.REDESIGN.WEEK_EMPTY');
        expect(root.querySelector('.empty-history')?.textContent).toContain('FASTING.REDESIGN.HISTORY_EMPTY_TITLE');
        fixture.componentRef.setInput('history', [
            createSession({
                startedAtUtc: utcInstant('2026-08-03T00:00:00Z'),
                endedAtUtc: utcInstant('2026-08-03T16:00:00Z'),
                status: 'Completed',
            }),
        ]);
        fixture.detectChanges();
        expect(root.querySelector('.week-empty')).not.toBeNull();
        expect(root.querySelector('.empty-history')).toBeNull();
        expect(root.querySelector('.fasting-redesign__history-row')).not.toBeNull();
    });

    it('labels an early ending and shows short sessions in minutes', () => {
        const early = createSession({
            status: 'Completed',
            startedAtUtc: utcInstant('2026-10-05T08:00:00Z'),
            endedAtUtc: utcInstant('2026-10-05T08:01:00Z'),
        });
        expect(component['historyStatusKey'](early)).toBe('FASTING.BADGE_ENDED_EARLY');
        expect(component['sessionDurationView'](early)).toEqual({ value: 1, unitKey: 'FASTING.MINUTES' });
    });

    it('describes an intermittent fast and its upcoming eating window', () => {
        fixture.componentRef.setInput('session', createSession());

        expect(component['phaseLabelKey']()).toBe('FASTING.FASTING_WINDOW');
        expect(component['nextPhaseLabelKey']()).toBe('FASTING.EATING_WINDOW');
        expect(component['flowView']()).toEqual({
            key: 'FASTING.REDESIGN.INTERMITTENT_FLOW',
            params: { fastHours: 16, eatHours: 8 },
        });
    });

    it('keeps the active session first in recent sessions without duplicating it', () => {
        const activeSession = createSession({ id: entityId<'fasting-session'>('active-session') });
        fixture.componentRef.setInput('session', activeSession);
        fixture.componentRef.setInput('history', [
            activeSession,
            createSession({
                id: entityId<'fasting-session'>('completed-session'),
                status: 'Completed',
                endedAtUtc: utcInstant('2026-08-11T14:00:00Z'),
            }),
        ]);

        expect(component['recentSessions']().map(session => session.id)).toEqual(['active-session', 'completed-session']);
    });

    it('updates the live history duration while keeping completed rows at their recorded duration', () => {
        fixture.componentRef.setInput('session', createSession());
        fixture.componentRef.setInput('history', [
            createSession({
                id: entityId<'fasting-session'>('completed-session'),
                status: 'Completed',
                startedAtUtc: utcInstant('2026-08-11T11:00:00Z'),
                endedAtUtc: utcInstant('2026-08-11T12:00:00Z'),
            }),
        ]);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const durations = (): string[] =>
            [...host.querySelectorAll('.fasting-redesign__history-row .result strong')].map(element => element.textContent.trim());
        expect(durations()).toEqual([`1 ${hoursLabel}`, `1 ${hoursLabel}`]);

        fixture.componentRef.setInput('now', new Date('2026-08-11T17:00:00Z'));
        fixture.detectChanges();

        expect(durations()).toEqual([`2 ${hoursLabel}`, `1 ${hoursLabel}`]);
    });

    it('links to session details without inferring wellbeing from an incomplete score', () => {
        fixture.componentRef.setInput('session', createSession({ moodLevel: 5 }));

        expect(component['wellbeing']().key).toBe('FASTING.REDESIGN.SESSION_DETAILS_TITLE');
    });

    it.each([
        { symptoms: ['dizziness'], expected: 'FASTING.REDESIGN.WELLBEING_SYMPTOMS' },
        { symptoms: ['good'], expected: 'FASTING.REDESIGN.WELLBEING_GOOD' },
        { symptoms: ['good', 'dizziness'], expected: 'FASTING.REDESIGN.WELLBEING_SYMPTOMS' },
    ])('keeps recorded symptoms visible for $symptoms', ({ symptoms, expected }) => {
        fixture.componentRef.setInput('session', createSession({ symptoms }));
        expect(component['wellbeing']().key).toBe(expected);
    });

    it('shows the latest raw ratings even after a much better check-in and for legacy sessions', () => {
        const scores = { hungerLevel: 5, energyLevel: 1, moodLevel: 1 };
        const time = utcInstant('2026-08-11T16:00:00Z');
        const expected = { key: 'FASTING.REDESIGN.WELLBEING_RATINGS', params: { hunger: 5, energy: 1, mood: 1, max: 5 } };
        fixture.componentRef.setInput('session', createSession({ ...scores, checkInAtUtc: time }));
        expect(component['wellbeing']()).toEqual(expected);

        const latest = { id: 'new', checkedInAtUtc: time, ...scores, symptoms: [], notes: null };
        const earlier = { ...latest, id: 'old', checkedInAtUtc: '2026-08-11T15:00:00Z', hungerLevel: 1, energyLevel: 5, moodLevel: 5 };
        for (const checkIns of [
            [earlier, latest],
            [latest, earlier],
        ]) {
            fixture.componentRef.setInput('session', createSession({ checkIns }));
            expect(component['wellbeing']()).toEqual(expected);
        }
    });

    it('shows real zero rates only after an ended fast in the period, independently of a check-in or an older success', () => {
        fixture.componentRef.setInput('session', createSession());
        const stats = {
            totalCompleted: 1,
            currentStreak: 0,
            averageDurationHours: 0,
            completionRateLast30Days: 0,
            checkInRateLast30Days: 0,
            lastCheckInAtUtc: '2026-08-11T16:00:00Z',
            topSymptom: null,
        };
        const host = fixture.nativeElement as HTMLElement;
        for (const empty of [stats, { ...stats, endedFastCountLast30Days: 0 }]) {
            fixture.componentRef.setInput('stats', empty);
            fixture.detectChanges();
            expect(host.querySelector('.fasting-redesign__summary-metrics')).toBeNull();
        }

        fixture.componentRef.setInput('stats', { ...stats, endedFastCountLast30Days: 1 });
        fixture.detectChanges();
        const metrics = host.querySelectorAll('.fasting-redesign__summary-metrics strong');
        expect(Array.from(metrics, metric => metric.textContent.trim()).slice(0, 2)).toEqual(['0%', '0%']);
    });

    it('describes an extended fast without promising a following eating phase', () => {
        fixture.componentRef.setInput('session', createSession({ planType: 'Extended', plannedDurationHours: 36 }));

        expect(component['phaseLabelKey']()).toBe('FASTING.EXTENDED_TYPE');
        expect(component['nextPhaseLabelKey']()).toBeNull();
        expect(component['flowView']()).toEqual({ key: 'FASTING.REDESIGN.EXTENDED_FLOW', params: { hours: 36 } });
        expect(component['protocolLabel']()).toBe('36 ч');
    });

    it('updates the extended protocol unit when the language changes', () => {
        fixture.componentRef.setInput('session', createSession({ planType: 'Extended', plannedDurationHours: 72 }));
        expect(component['protocolLabel']()).toBe('72 ч');

        hoursLabel = 'h';
        translate.use('en');

        expect(component['protocolLabel']()).toBe('72 h');
    });

    it('labels a short extended fast in hours in both the hero and weekly rhythm', () => {
        const session = createSession({
            planType: 'Extended',
            plannedDurationHours: 2,
            startedAtUtc: utcInstant(new Date(TUESDAY_MORNING_START).toISOString()),
            endedAtUtc: utcInstant(new Date(TUESDAY_MORNING_END).toISOString()),
            status: 'Completed',
        });
        fixture.componentRef.setInput('session', session);
        fixture.componentRef.setInput('history', [session]);
        fixture.componentRef.setInput('now', new Date(TUESDAY_AFTERNOON));
        expect(component['protocolLabel']()).toBe('2 ч');
        expect(requiredItem(component['rhythmDays'](), 1).durationLabel).toBe('2 ч');
        hoursLabel = 'h';
        translate.use('en');
        expect(component['protocolLabel']()).toBe('2 h');
        expect(requiredItem(component['rhythmDays'](), 1).durationLabel).toBe('2 h');
    });

    it('keeps intermittent fasting ratios in the hero and weekly rhythm', () => {
        const session = createSession({
            planType: 'Intermittent',
            plannedDurationHours: INTERMITTENT_HOURS,
            startedAtUtc: utcInstant(new Date(TUESDAY_MORNING_START).toISOString()),
            endedAtUtc: utcInstant(new Date(TUESDAY_MORNING_END).toISOString()),
            status: 'Completed',
        });
        fixture.componentRef.setInput('session', session);
        fixture.componentRef.setInput('history', [session]);
        fixture.componentRef.setInput('now', new Date(TUESDAY_AFTERNOON));
        expect(component['protocolLabel']()).toBe('16:8');
        expect(requiredItem(component['rhythmDays'](), 1).durationLabel).toBe('16:8');
    });

    it.each([
        ['FastDay', 1, 2, 'FASTING.FAST_DAY'],
        ['FastDay', 2, 2, 'FASTING.EAT_DAY'],
        ['EatDay', 1, 2, 'FASTING.EAT_DAY'],
        ['EatDay', 2, 2, 'FASTING.FAST_DAY'],
    ] as const)('describes the next cyclic day after %s day %s of %s', (occurrenceKind, day, total, expected) => {
        fixture.componentRef.setInput('now', new Date('2026-08-12T08:00:00Z'));
        fixture.componentRef.setInput(
            'session',
            createSession({
                planType: 'Cyclic',
                occurrenceKind,
                cyclicFastDays: 2,
                cyclicEatDays: 2,
                cyclicPhaseDayNumber: day,
                cyclicPhaseDayTotal: total,
            }),
        );
        expect(component['nextPhaseLabelKey']()).toBe(expected);
    });

    it('shows the break before the next eating day and uses the phase length from the plan', () => {
        const day = createSession({
            planType: 'Cyclic',
            occurrenceKind: 'EatDay',
            cyclicPhaseDayNumber: 1,
            cyclicEatDays: 2,
            cyclicFastDays: 1,
            plannedDurationHours: 8,
        });
        fixture.componentRef.setInput('session', day);
        expect(component['plannedFood']()).toBeNull();
        expect(component['nextPhaseLabelKey']()).toBe('FASTING.PHASES.BREAK');
        expect(component['historyTypeLabelKey'](day)).toBe('FASTING.EAT_DAY');
        expect(component['historyProtocolLabel'](day)).toBe('1/2');
        fixture.componentRef.setInput('now', new Date('2026-08-11T23:00:00Z'));
        expect(component['nextPhaseLabelKey']()).toBe('FASTING.EAT_DAY');
    });

    it('describes the current and next phases of a cyclic session', () => {
        const cyclicSession = createSession({
            planType: 'Cyclic',
            occurrenceKind: 'EatingWindow',
            cyclicFastDays: 2,
            cyclicEatDays: 1,
        });
        fixture.componentRef.setInput('session', cyclicSession);

        expect(component['phaseLabelKey']()).toBe('FASTING.EATING_WINDOW');
        expect(component['nextPhaseLabelKey']()).toBe('FASTING.FASTING_WINDOW');
        expect(component['flowView']()).toEqual({
            key: 'FASTING.REDESIGN.CYCLIC_FLOW',
            params: { fastDays: 2, eatDays: 1 },
        });
        expect(component['historyTypeLabelKey'](cyclicSession)).toBe('FASTING.CYCLIC_TYPE');
        expect(component['historyProtocolLabel'](cyclicSession)).toBe('2:1 · 16:8');
    });

    it('builds detailed labels for recent intermittent and extended sessions', () => {
        const intermittent = createSession({ status: 'Completed', endedAtUtc: utcInstant('2026-08-11T16:00:00Z') });
        const extended = createSession({
            planType: 'Extended',
            plannedDurationHours: 36,
            status: 'Completed',
            endedAtUtc: utcInstant('2026-08-11T16:00:00Z'),
        });

        expect(component['historyTypeLabelKey'](intermittent)).toBe('FASTING.INTERMITTENT_TYPE');
        expect(component['historyProtocolLabel'](intermittent)).toBe('16:8');
        expect(component['historyTypeLabelKey'](extended)).toBe('FASTING.EXTENDED_TYPE');
        expect(component['historyProtocolLabel'](extended)).toBe(`36 ${hoursLabel}`);
    });

    it('groups sessions by their local calendar day in the current week', () => {
        fixture.componentRef.setInput('session', null);
        fixture.componentRef.setInput('now', new Date(TUESDAY_AFTERNOON));
        fixture.componentRef.setInput('history', [
            createSession({
                id: entityId<'fasting-session'>('completed-1'),
                startedAtUtc: utcInstant(new Date(TUESDAY_MORNING_START).toISOString()),
                endedAtUtc: utcInstant(new Date(TUESDAY_MORNING_END).toISOString()),
                status: 'Completed',
            }),
            createSession({
                id: entityId<'fasting-session'>('completed-2'),
                startedAtUtc: utcInstant(new Date(TUESDAY_MIDDAY_START).toISOString()),
                endedAtUtc: utcInstant(new Date(TUESDAY_MIDDAY_END).toISOString()),
                status: 'Completed',
            }),
            createSession({
                id: entityId<'fasting-session'>('interrupted-1'),
                startedAtUtc: utcInstant(new Date(TUESDAY_AFTERNOON_START).toISOString()),
                endedAtUtc: utcInstant(new Date(TUESDAY_AFTERNOON_END).toISOString()),
                status: 'Interrupted',
            }),
        ]);

        const days = component['rhythmDays']();

        expect(days.map(day => day.durationLabel)).toEqual(['-', 'Сессий: 3', '-', '-', '-', '-', '-']);
        expect(days[1]).toMatchObject({ dayKey: 'FASTING.REDESIGN.DAY_2', completed: false });
        expect(requiredItem(days, 1).progress).toBeCloseTo(EXPECTED_TUESDAY_PROGRESS);
    });
});

// eslint-disable-next-line max-lines-per-function -- notes, alerts, and insights exercise the same fully rendered component contract.
describe('FastingRedesignPreviewComponent notes', () => {
    it.each([
        ['FastingWindow', 'FASTING.FASTING_WINDOW'],
        ['EatingWindow', 'FASTING.EATING_WINDOW'],
    ] as const)('names the timeline for its %s phase', async (occurrenceKind, expectedName) => {
        await TestBed.configureTestingModule({
            imports: [FastingRedesignPreviewComponent],
            providers: [provideTranslateTesting()],
        }).compileComponents();
        const fixture = TestBed.createComponent(FastingRedesignPreviewComponent);
        for (const [name, value] of Object.entries({
            session: createSession({ occurrenceKind }),
            stats: null,
            history: [],
            elapsedFormatted: '01:00:00',
            remainingFormatted: '15:00:00',
            progressPercent: TEST_PROGRESS_PERCENT,
            now: new Date('2026-08-11T16:00:00Z'),
            selectedProtocol: SELECTED_INTERMITTENT_PROTOCOL,
        })) {
            fixture.componentRef.setInput(name, value);
        }
        fixture.detectChanges();
        const timeline = (fixture.nativeElement as HTMLElement).querySelector('.fasting-redesign__timeline');
        expect(timeline?.getAttribute('aria-label')).toBe(expectedName);
        expect(timeline?.getAttribute('aria-valuenow')).toBe(String(TEST_PROGRESS_PERCENT));
    });

    it('keeps active notes visible and opens historical session details from its row', async () => {
        await TestBed.configureTestingModule({
            imports: [FastingRedesignPreviewComponent],
            providers: [provideTranslateTesting()],
        }).compileComponents();

        const fixture = TestBed.createComponent(FastingRedesignPreviewComponent);
        fixture.componentRef.setInput(
            'session',
            createSession({ notes: 'Active session note', checkInNotes: 'Active wellbeing note', moodLevel: 4 }),
        );
        fixture.componentRef.setInput('stats', null);
        fixture.componentRef.setInput('history', [
            createSession({
                id: entityId<'fasting-session'>('history-with-notes'),
                endedAtUtc: utcInstant('2026-08-11T16:00:00Z'),
                status: 'Completed',
                notes: 'Historical session note',
                checkInNotes: 'Historical wellbeing note',
            }),
        ]);
        fixture.componentRef.setInput('elapsedFormatted', '01:00:00');
        fixture.componentRef.setInput('remainingFormatted', '15:00:00');
        fixture.componentRef.setInput('progressPercent', TEST_PROGRESS_PERCENT);
        fixture.componentRef.setInput('now', new Date('2026-08-11T16:00:00Z'));
        fixture.componentRef.setInput('selectedProtocol', SELECTED_INTERMITTENT_PROTOCOL);
        fixture.detectChanges();

        const detailsRequested = vi.fn();
        fixture.componentInstance['sessionDetailsRequested'].subscribe(detailsRequested);
        requiredItem(
            (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.fasting-redesign__history-row'),
            1,
        ).click();

        const text = (fixture.nativeElement as HTMLElement).textContent;
        expect(text).toContain('Active session note');
        expect(text).toContain('Active wellbeing note');
        expect(text).not.toContain('Historical session note');
        expect(text).not.toContain('Historical wellbeing note');
        expect(detailsRequested).toHaveBeenCalledWith(expect.objectContaining({ id: 'history-with-notes' }));
    });

    it('presents restored alerts and personal insights in the redesigned layout', async () => {
        await TestBed.configureTestingModule({
            imports: [FastingRedesignPreviewComponent],
            providers: [provideTranslateTesting()],
        }).compileComponents();

        const fixture = TestBed.createComponent(FastingRedesignPreviewComponent);
        fixture.componentRef.setInput('session', createSession());
        fixture.componentRef.setInput('stats', {
            totalCompleted: 3,
            currentStreak: 2,
            averageDurationHours: 14,
            completionRateLast30Days: 75,
            checkInRateLast30Days: 50,
            lastCheckInAtUtc: '2026-08-11T16:00:00Z',
            topSymptom: 'headache',
        });
        fixture.componentRef.setInput('history', []);
        fixture.componentRef.setInput('elapsedFormatted', '01:00:00');
        fixture.componentRef.setInput('remainingFormatted', '15:00:00');
        fixture.componentRef.setInput('progressPercent', TEST_PROGRESS_PERCENT);
        fixture.componentRef.setInput('now', new Date('2026-08-11T16:00:00Z'));
        fixture.componentRef.setInput('selectedProtocol', SELECTED_INTERMITTENT_PROTOCOL);
        fixture.componentRef.setInput('alerts', [
            {
                message: { id: 'alert-1', titleKey: 'alert', bodyKey: 'body', tone: 'warning', bodyParams: null },
                severity: 'warning',
                title: 'Check how you feel',
                body: 'Your latest check-in deserves attention.',
            },
        ]);
        fixture.componentRef.setInput('insights', [
            {
                message: { id: 'insight-1', titleKey: 'insight', bodyKey: 'body', tone: 'positive', bodyParams: null },
                severity: 'success',
                title: 'A stable pattern',
                body: 'Your recent sessions are consistent.',
            },
            {
                message: { id: 'symptom-dizziness', titleKey: 'symptom', bodyKey: 'body', tone: 'warning', bodyParams: null },
                severity: 'warning',
                title: 'Recurring symptom',
                body: 'Dizziness was recorded in several check-ins.',
            },
            {
                message: { id: 'shorter-fasts', titleKey: 'shorter', bodyKey: 'body', tone: 'neutral', bodyParams: null },
                severity: 'info',
                title: 'Shorter sessions',
                body: 'Your check-in ratings differed by session length.',
            },
        ]);
        fixture.detectChanges();

        const dismissRequested = vi.fn();
        fixture.componentInstance['alertDismissRequested'].subscribe(dismissRequested);
        const alertButtons = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.fasting-redesign__alert button');
        requiredItem(alertButtons, 1).click();

        const text = (fixture.nativeElement as HTMLElement).textContent;
        expect(text).toContain('Check how you feel');
        expect(text).toContain('A stable pattern');
        expect(text).toContain('Dizziness was recorded in several check-ins.');
        expect(text).toContain('Your check-in ratings differed by session length.');
        const observations = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('article.fasting-redesign__observation'));
        expect(observations.map(card => card.querySelector('fd-ui-icon')?.textContent.trim())).toEqual([
            'trending_up',
            'warning_amber',
            'lightbulb_outline',
        ]);
        expect(observations.map(card => card.classList.contains('fasting-redesign__observation--warning'))).toEqual([false, true, false]);
        expect(text).toContain('75%');
        expect(dismissRequested).toHaveBeenCalledWith('alert-1');
    });
});

describe('FastingRedesignPreviewComponent active management action', () => {
    it.each(['Extended', 'Cyclic'] as const)('opens management for %s without ending the session', async planType => {
        await TestBed.configureTestingModule({
            imports: [FastingRedesignPreviewComponent],
            providers: [provideTranslateTesting()],
        }).compileComponents();
        const fixture = TestBed.createComponent(FastingRedesignPreviewComponent);
        for (const [name, value] of Object.entries({
            session: createSession({ planType }),
            stats: null,
            history: [],
            elapsedFormatted: '01:00:00',
            remainingFormatted: '15:00:00',
            progressPercent: TEST_PROGRESS_PERCENT,
            now: new Date('2026-08-11T16:00:00Z'),
            selectedProtocol: SELECTED_INTERMITTENT_PROTOCOL,
        })) {
            fixture.componentRef.setInput(name, value);
        }
        fixture.detectChanges();
        const management = vi.fn();
        const ending = vi.fn();
        fixture.componentInstance.sessionManagementRequested.subscribe(management);
        fixture.componentInstance.manageRequested.subscribe(ending);
        const host = fixture.nativeElement as HTMLElement;
        const action = [...host.querySelectorAll<HTMLButtonElement>('button')].find(button =>
            button.textContent.includes('FASTING.REDESIGN.MANAGE'),
        );

        expect(action).toBeDefined();
        action?.click();
        expect(management).toHaveBeenCalledTimes(1);
        expect(ending).not.toHaveBeenCalled();

        fixture.componentRef.setInput('session', createSession());
        fixture.detectChanges();
        expect(host.textContent).not.toContain('FASTING.REDESIGN.MANAGE');
    });
});

it('keeps completed daily progress while another session in the history is still active', async () => {
    await TestBed.configureTestingModule({
        imports: [FastingRedesignPreviewComponent],
        providers: [provideTranslateTesting(), TUESDAY_LOCAL_DAY],
    }).compileComponents();

    const active = createSession({ startedAtUtc: utcInstant(new Date(TUESDAY_AFTERNOON_START).toISOString()) });
    const completed = createSession({
        id: entityId<'fasting-session'>('completed-earlier'),
        startedAtUtc: utcInstant(new Date(TUESDAY_MORNING_START).toISOString()),
        endedAtUtc: utcInstant(new Date(TUESDAY_MORNING_END).toISOString()),
        initialPlannedDurationHours: 1,
        plannedDurationHours: 1,
        protocol: 'CustomIntermittent',
        status: 'Completed',
        isCompleted: true,
    });
    const fixture = TestBed.createComponent(FastingRedesignPreviewComponent);
    for (const [name, value] of Object.entries({
        session: active,
        stats: null,
        history: [active, completed],
        elapsedFormatted: '01:00:00',
        remainingFormatted: '15:00:00',
        progressPercent: TEST_PROGRESS_PERCENT,
        now: new Date(TUESDAY_AFTERNOON),
        selectedProtocol: SELECTED_INTERMITTENT_PROTOCOL,
    })) {
        fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const today = [...host.querySelectorAll('.fasting-redesign__day')].find(day => day.textContent.includes('FASTING.REDESIGN.DAY_2'));
    const ring = today?.querySelector<HTMLElement>('.fasting-redesign__day-ring');
    expect(ring?.style.getPropertyValue('--fd-fasting-day-progress')).toBe('100%');
    expect(ring?.querySelector('fd-ui-icon')).toBeInstanceOf(Element);
});

it('leaves the date range blank before any rhythm days are available', () => {
    TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
    const fixture = TestBed.createComponent(FastingRedesignHistoryComponent);
    fixture.componentRef.setInput('today', new Date(TUESDAY_AFTERNOON));
    fixture.componentRef.setInput('rhythmDays', []);
    fixture.componentRef.setInput('recentRows', []);
    fixture.componentRef.setInput('currentLocale', 'en');
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[data-tour-id="fasting-stats"] header > span')?.textContent).toBe('');
    expect(root.textContent).toContain('FASTING.REDESIGN.WEEK_EMPTY');
});

it('distinguishes the food window from a full day in a 1+2 cycle', () => {
    const day = createSession({
        planType: 'Cyclic',
        protocol: 'Cyclic',
        occurrenceKind: 'EatDay',
        plannedDurationHours: 8,
        cyclicFastDays: 1,
        cyclicEatDays: 2,
        cyclicPhaseDayNumber: 1,
        cyclicPhaseDayTotal: 2,
    });
    expect(cycleAdvance(day, new Date('2026-08-11T22:59:59Z'))).toMatchObject({
        samePhase: true,
        actionKey: 'FASTING.SKIP_DAY',
        messageKey: 'FASTING.SKIP_EATING_DAY_CONFIRM_MESSAGE',
    });
    expect(cycleAdvance(day, new Date('2026-08-11T23:00:00Z'))).toMatchObject({
        samePhase: true,
        day: 3,
        messageKey: 'FASTING.PHASES.ADVANCE_EARLY',
    });
    expect(cycleAdvance(day, new Date('2026-08-12T15:00:00Z'))).toMatchObject({
        samePhase: true,
        day: 3,
        messageKey: 'FASTING.PHASES.ADVANCE',
    });
    expect(cycleAdvance({ ...day, cyclicPhaseDayNumber: 2 }, new Date('2026-08-12T15:00:00Z'))).toMatchObject({
        samePhase: false,
        day: 1,
        actionKey: 'FASTING.START_FAST_NOW',
    });
});

it('advances each fasting day in a 2+1 cycle unless a phase change was explicitly requested', () => {
    const day = createSession({
        planType: 'Cyclic',
        protocol: 'Cyclic',
        occurrenceKind: 'FastDay',
        plannedDurationHours: 24,
        cyclicFastDays: 2,
        cyclicEatDays: 1,
        cyclicPhaseDayNumber: 1,
        cyclicPhaseDayTotal: 2,
    });
    const reached = new Date('2026-08-12T15:00:00Z');
    const fractionalDay = 1.5;
    expect(cycleAdvance({ ...day, cyclicPhaseDayNumber: fractionalDay }, reached)).toBeNull();
    expect(cycleAdvance(day, reached)).toMatchObject({ samePhase: true, day: 2, actionKey: 'FASTING.SKIP_DAY' });
    expect(cycleAdvance(day, reached, true)).toMatchObject({ samePhase: false, day: 3, actionKey: 'FASTING.SKIP_FASTING_PERIOD' });
    expect(cycleAdvance({ ...day, cyclicPhaseDayNumber: 2 }, reached)).toMatchObject({ samePhase: false, day: 3 });
});

function createSession(overrides: Partial<FastingSession> = {}): FastingSession {
    return {
        id: entityId<'fasting-session'>('session-1'),
        startedAtUtc: utcInstant('2026-08-11T15:00:00Z'),
        endedAtUtc: null,
        initialPlannedDurationHours: 16,
        addedDurationHours: 0,
        durationRevision: 0,
        plannedDurationHours: 16,
        protocol: 'Fast16Eat8',
        planType: 'Intermittent',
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
        ...overrides,
    };
}

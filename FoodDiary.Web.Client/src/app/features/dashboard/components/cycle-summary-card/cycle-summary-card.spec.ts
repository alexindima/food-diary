import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import {
    CYCLE_TRACKING_MODE_NO_PERIOD,
    CYCLE_TRACKING_MODE_POSTPARTUM_LACTATION,
    CYCLE_TRACKING_MODE_PREGNANCY,
    CYCLE_TRACKING_MODE_TRYING_TO_CONCEIVE,
    type CyclePredictions,
    type CycleResponse,
    type MenstrualEpisode,
} from '../../../../shared/models/cycle.data';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { CYCLE_CHECK_IN_ACTIONS } from '../../../cycle-tracking/contracts/cycle-check-in-actions';
import { DashboardLocalDayFacade } from '../../lib/dashboard-local-day.facade';
import { CycleSummaryCardComponent } from './cycle-summary-card';
import { buildCycleWeek } from './cycle-week';

const EPISODE: MenstrualEpisode = {
    id: entityId<'menstrual-episode'>('episode-1'),
    cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
    startDate: calendarDate('2026-05-01T00:00:00.000Z'),
    endDate: null,
    status: 1,
    excludedFromPredictions: false,
};
const CYCLE: CycleResponse = {
    id: entityId<'cycle-profile'>('cycle-1'),
    userId: entityId<'user'>('user-1'),
    mode: CYCLE_TRACKING_MODE_TRYING_TO_CONCEIVE,
    goal: 0,
    reproductiveState: 0,
    hideFromDashboard: false,
    confidence: 1,
    trackingStartDate: calendarDate('2026-05-01T00:00:00.000Z'),
    averageCycleLength: 28,
    averagePeriodLength: 5,
    lutealLength: 14,
    isRegular: true,
    isOnboardingComplete: true,
    showFertilityEstimates: true,
    discreetNotifications: true,
    bleedingEntries: [],
    symptoms: [],
    factors: [],
    fertilitySignals: [],
    menstrualEpisodes: [EPISODE],
    predictions: null,
};

const PREDICTIONS: CyclePredictions = {
    confidence: 'Moderate',
    rationale: '',
    nextPeriodStartFrom: calendarDate('2026-05-28T00:00:00Z'),
    nextPeriodStartTo: calendarDate('2026-05-31T00:00:00Z'),
};
const TODAY = '2026-05-27';
const DAYS = 7;
const CYCLE_DAY = 27;
const WEEKEND_DAYS = 2;
const FORECAST_DAYS = 4;

type CardFixture = {
    fixture: ComponentFixture<CycleSummaryCardComponent>;
    root: HTMLElement;
    button: (selector: string) => HTMLButtonElement;
    today: WritableSignal<Date>;
    confirmPeriodStart: ReturnType<typeof vi.fn>;
};

async function renderAsync(cycle: CycleResponse | null = CYCLE): Promise<CardFixture> {
    const today = signal(new Date(`${TODAY}T00:00:00`));
    const confirmPeriodStart = vi.fn(() => of(CYCLE));
    await TestBed.configureTestingModule({
        imports: [CycleSummaryCardComponent],
        providers: [
            provideTranslateTesting(),
            provideRouter([]),
            { provide: DashboardLocalDayFacade, useValue: { today } },
            { provide: CYCLE_CHECK_IN_ACTIONS, useValue: { confirmPeriodStart } },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(CycleSummaryCardComponent);
    const root = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('cycle', cycle);
    fixture.componentRef.setInput('predictions', PREDICTIONS);
    fixture.componentRef.setInput('referenceDate', today());
    fixture.componentRef.setInput('isLoading', false);
    fixture.detectChanges();
    function button(selector: string): HTMLButtonElement {
        const element = root.querySelector<HTMLButtonElement>(selector);
        if (!(element instanceof HTMLButtonElement)) {
            throw new Error(`Missing button ${selector}`);
        }
        return element;
    }
    return { fixture, root, button, today, confirmPeriodStart };
}

describe('Cycle summary week', () => {
    it('shows the whole inclusive prediction interval, keeps the local day and opens the selected journal date', async () => {
        const { root, button, fixture, today } = await renderAsync();
        const days = root.querySelectorAll('.cycle-summary-card__day');
        expect(days).toHaveLength(DAYS);
        expect(button('[aria-pressed="true"]').textContent).toContain('27');
        expect(root.querySelectorAll('.is-forecast')).toHaveLength(FORECAST_DAYS);
        expect(root.querySelectorAll('.cycle-summary-card__day:disabled')).toHaveLength(FORECAST_DAYS);
        expect(root.querySelector('.cycle-summary-card__forecast strong')?.textContent).toMatch(/28.*31/);
        button('.cycle-summary-card__day').click();
        fixture.detectChanges();
        expect(root.querySelector('a')?.getAttribute('href')).toBe('/cycle-tracking?date=2026-05-25');
        expect(button('[aria-pressed="true"]').textContent).toContain('25');
        today.set(new Date('2026-05-29T00:00:00'));
        fixture.detectChanges();
        expect(root.querySelectorAll('.cycle-summary-card__day:disabled')).toHaveLength(WEEKEND_DAYS);
        fixture.componentRef.setInput('referenceDate', '2026-05-28');
        fixture.detectChanges();
        expect(button('[aria-pressed="true"]').textContent).toContain('28');
        expect(root.querySelector('a')?.getAttribute('href')).toBe('/cycle-tracking?date=2026-05-28');
    });

    it('keeps setup actionable, removes private content after a profile is removed and keeps the journal available while refreshing', async () => {
        const { root, button, fixture } = await renderAsync();
        const setup = vi.fn();
        fixture.componentInstance.setupAction.subscribe(setup);
        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        expect(button('.cycle-summary-card__footer button').disabled).toBe(true);
        expect(root.querySelector('a')?.hidden).toBe(false);
        fixture.componentRef.setInput('cycle', null);
        fixture.componentRef.setInput('isLoading', false);
        fixture.detectChanges();
        expect(root.querySelector('a')).toBeNull();
        expect(root.querySelector('.cycle-summary-card__week')).toBeNull();
        button('.cycle-summary-card__setup button').click();
        expect(setup).toHaveBeenCalledOnce();
    });

    it('opens the note editor on the selected date and discards it when the dashboard date changes', async () => {
        const { root, fixture, button } = await renderAsync({
            ...CYCLE,
            dayNotes: [{ date: calendarDate('2026-05-25T00:00:00Z'), notes: 'Sample' }],
        });
        button('.cycle-summary-card__day').click();
        fixture.detectChanges();
        expect(root.textContent).toContain('CYCLE_CARD.EDIT');
        button('.cycle-summary-card__footer button').click();
        fixture.detectChanges();
        expect(root.querySelector('textarea')?.value).toBe('Sample');
        fixture.componentRef.setInput('referenceDate', '2026-05-20');
        fixture.detectChanges();
        expect(root.querySelector('fd-cycle-quick-check')).toBeNull();
        expect(root.querySelector('a')?.getAttribute('href')).toContain('2026-05-20');
    });

    it('confirms only by explicit submit and requests the updated snapshot', async () => {
        const { fixture, button, confirmPeriodStart, root } = await renderAsync();
        const refresh = vi.fn();
        fixture.componentInstance.refresh.subscribe(refresh);
        button('.cycle-summary-card__day').click();
        fixture.detectChanges();
        button('.cycle-summary-card__footer button').click();
        fixture.detectChanges();
        button('.cycle-check__fields fd-ui-button button').click();
        fixture.detectChanges();
        expect(confirmPeriodStart).not.toHaveBeenCalled();
        button('button[type="submit"]').click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(confirmPeriodStart).toHaveBeenCalledWith(CYCLE.id, '2026-05-25');
        expect(refresh).toHaveBeenCalledOnce();
        expect(root.querySelector('fd-cycle-quick-check')).toBeNull();
    });
});

function week(selected: string, cycle = CYCLE, predictions: CyclePredictions | null = PREDICTIONS): ReturnType<typeof buildCycleWeek> {
    return buildCycleWeek({ cycle, predictions, reference: selected, selected, today: TODAY, locale: 'ru' });
}

describe('Calendar labels on the dashboard', () => {
    it('anchors to the latest recorded start at UTC midnight and does not turn an expired forecast into today', () => {
        expect(week(TODAY)?.number).toBe(CYCLE_DAY);
        expect(week('2026-05-31')?.description).toBe('CYCLE_CARD.FORECAST');
        const past = week('2026-06-02');
        expect(past?.description).toBe('CYCLE_CARD.EXPIRED');
        expect(past?.lastStart).toContain('1 мая');
        expect(past?.value).toBe('');
        expect(past?.number).toBeNull();
        expect(past?.days.some(day => day.forecast)).toBe(false);
        expect(week('2026-06-02', { ...CYCLE, menstrualEpisodes: [] })?.description).toBe('CYCLE_CARD.EXPIRED');
    });

    it('keeps days across year and leap-month boundaries, including an active day inside a forecast', () => {
        const range = { ...PREDICTIONS, nextPeriodStartFrom: calendarDate('2026-12-31'), nextPeriodStartTo: calendarDate('2027-01-02') };
        const current = week('2026-12-31', CYCLE, range);
        expect(current?.days.map(item => item.key)).toEqual([
            '2026-12-28',
            '2026-12-29',
            '2026-12-30',
            '2026-12-31',
            '2027-01-01',
            '2027-01-02',
            '2027-01-03',
        ]);
        expect(current?.value).toMatch(/2026.*2027/);
        expect(week('2028-03-01')?.days.some(item => item.key === '2028-02-29')).toBe(true);
    });

    it('never assumes days after an open episode are logged, or exposes notes and profile details on the overview', async () => {
        const episode = { ...EPISODE, startDate: calendarDate('2026-05-26') };
        const { root } = await renderAsync({
            ...CYCLE,
            menstrualEpisodes: [episode],
            dayNotes: [{ date: calendarDate(TODAY), notes: 'Private text' }],
        });
        expect(root.querySelectorAll('.cycle-summary-card__day.is-period')).toHaveLength(1);
        expect(root.querySelector('.has-entry[aria-pressed="true"]')).toBeInstanceOf(HTMLButtonElement);
        expect(root.textContent).not.toContain('Private text');
        expect(root.textContent).not.toContain('TRYING_TO_CONCEIVE');
        expect(week('2026-05-26', { ...CYCLE, menstrualEpisodes: [episode] })?.canConfirm).toBe(false);
    });

    it('does not show an unbounded day number after a long break with no forecast', () => {
        const view = week('2026-12-31', CYCLE, null);
        expect(view?.description).toBe('CYCLE_CARD.EXPIRED');
        expect(view?.lastStart).toContain('1 мая');
        expect(view?.number).toBeNull();
        expect(week(TODAY, CYCLE, null)?.number).toBe(CYCLE_DAY);
    });

    it('uses the configured profile without treating its tracking start as a recorded period', () => {
        const result = week(TODAY, { ...CYCLE, menstrualEpisodes: [] }, null);
        expect(result?.number).toBeNull();
        expect(result?.title).toBe('CYCLE_CARD.LEARNING');
        expect(result?.canConfirm).toBe(true);
    });

    it.each([CYCLE_TRACKING_MODE_PREGNANCY, CYCLE_TRACKING_MODE_POSTPARTUM_LACTATION, CYCLE_TRACKING_MODE_NO_PERIOD] as const)(
        'suppresses forecasts and start confirmation for mode %i',
        mode => {
            const view = week(TODAY, { ...CYCLE, mode });
            expect(view?.title).toBe('CYCLE_CARD.PAUSED');
            expect(view?.canConfirm).toBe(false);
            expect(view?.value).toBe('');
            expect(view?.number).toBeNull();
        },
    );
});

describe('Cycle dates and separate daily logs', () => {
    it('keeps a bleeding log separate from a confirmed period start and marks the other logged days', () => {
        const cycle: CycleResponse = {
            ...CYCLE,
            bleedingEntries: [
                { id: entityId<'bleeding-entry'>('bleeding'), cycleProfileId: CYCLE.id, date: calendarDate(TODAY), type: 0, flow: 1 },
            ],
            symptoms: [
                {
                    id: entityId<'cycle-symptom-entry'>('symptom'),
                    cycleProfileId: CYCLE.id,
                    date: calendarDate('2026-05-26'),
                    category: 0,
                    intensity: 1,
                    tags: [],
                },
            ],
            fertilitySignals: [{ id: entityId<'fertility-signal'>('signal'), cycleProfileId: CYCLE.id, date: calendarDate('2026-05-25') }],
        };
        delete cycle.menstrualEpisodes;
        const result = week(TODAY, cycle, null);
        expect(result?.description).toBe('CYCLE_CARD.PERIOD');
        expect(result?.days.filter(day => day.hasEntry).map(day => day.key)).toEqual(['2026-05-25', '2026-05-26', TODAY]);
        expect(result?.days.find(day => day.current)).toMatchObject({ period: true, confirmed: false });
        expect(result?.value).toBe('');
    });

    it('asks for a journal check when history is ambiguous and the forecast is unavailable', () => {
        expect(week(TODAY, CYCLE, { confidence: 'Moderate', rationale: '', reasonCodes: ['ambiguous_episode_history'] })).toMatchObject({
            title: 'CYCLE_CARD.NO_FORECAST',
            description: 'CYCLE_CARD.CHECK_JOURNAL',
        });
    });

    it.each(['2026-02-30', '2026-05-27T00:00:00Z'])('rejects invalid or noncanonical selection %s', selected => {
        expect(week(selected)).toBeNull();
    });

    it('closes a cancelled note without refreshing and refuses to reopen during a reload', async () => {
        const { fixture, button, root } = await renderAsync();
        const refresh = vi.fn();
        fixture.componentInstance.refresh.subscribe(refresh);
        button('.cycle-summary-card__footer button').click();
        fixture.detectChanges();
        const editor = root.querySelector('fd-cycle-quick-check');
        expect(editor).toBeInstanceOf(HTMLElement);
        editor?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();
        expect(root.querySelector('textarea')).toBeNull();
        expect(refresh).not.toHaveBeenCalled();
        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        fixture.componentInstance['openEditor']();
        fixture.componentRef.setInput('isLoading', false);
        fixture.detectChanges();
        expect(root.querySelector('textarea')).toBeNull();
    });
});

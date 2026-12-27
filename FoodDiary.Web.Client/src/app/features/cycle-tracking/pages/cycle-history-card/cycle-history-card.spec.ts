import { TestBed } from '@angular/core/testing';
import { assert, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import {
    BLEEDING_TYPE_BLEEDING,
    BLEEDING_TYPE_SPOTTING,
    type BleedingEntry,
    CYCLE_FLOW_LIGHT,
    MENSTRUAL_EPISODE_STATUS_CONFIRMED,
    MENSTRUAL_EPISODE_STATUS_INFERRED,
    type MenstrualEpisode,
} from '../../../../shared/models/cycle.data';
import { calendarDate, optionalCalendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { CycleHistoryCardComponent } from './cycle-history-card';

const profile = entityId<'cycle-profile'>('cycle-1');

function episode(start: string, end: string | null = null): MenstrualEpisode {
    return {
        id: entityId<'menstrual-episode'>(start),
        cycleProfileId: profile,
        startDate: calendarDate(start),
        endDate: optionalCalendarDate(end),
        status: MENSTRUAL_EPISODE_STATUS_CONFIRMED,
        excludedFromPredictions: false,
    };
}

function bleeding(date: string): BleedingEntry {
    return {
        id: entityId<'bleeding-entry'>(date),
        cycleProfileId: profile,
        date: calendarDate(date),
        type: BLEEDING_TYPE_BLEEDING,
        flow: CYCLE_FLOW_LIGHT,
    };
}

function render(
    menstrualEpisodes: MenstrualEpisode[],
    bleedingEntries: BleedingEntry[] = [],
): {
    root: HTMLElement;
    add: ReturnType<typeof vi.fn>;
    history: ReturnType<typeof vi.fn>;
} {
    TestBed.configureTestingModule({ imports: [CycleHistoryCardComponent], providers: [provideTranslateTesting()] });
    const fixture = TestBed.createComponent(CycleHistoryCardComponent);
    fixture.componentRef.setInput('cycle', { menstrualEpisodes, bleedingEntries });
    fixture.componentRef.setInput('today', new Date('2026-12-26T19:10:00'));
    fixture.componentRef.setInput('locale', 'ru-RU');
    const add = vi.fn();
    const history = vi.fn();
    fixture.componentInstance.addDates.subscribe(add);
    fixture.componentInstance.historyRequested.subscribe(history);
    fixture.detectChanges();
    const root: unknown = fixture.nativeElement;
    assert.instanceOf(root, HTMLElement);
    return { root, add, history };
}

describe('CycleHistoryCardComponent', () => {
    it('keeps the add action available in an empty history without a timeline or legend', () => {
        const { root, add } = render([]);
        expect(root.textContent).toContain('CYCLE_INSIGHTS.NEED_STARTS');
        expect(root.querySelector('.history-row')).toBeNull();
        expect(root.querySelector('.legend:not([hidden])')).toBeNull();
        const actions = root.querySelectorAll('button');
        expect(actions).toHaveLength(2);
        expect(requiredItem(actions, 0).textContent).toContain('CYCLE_INSIGHTS.ALL_DATES');
        requiredItem(actions, 1).click();
        expect(add).toHaveBeenCalledOnce();
    });

    it('shows one full comparison track together with dates, duration and both actions', () => {
        const { root, add, history } = render([episode('2026-11-05'), episode('2026-12-03')]);
        const rows = root.querySelectorAll('.history-row');
        expect(rows).toHaveLength(1);
        const row = requiredItem(rows, 0);
        expect(row.querySelector('.dates')?.textContent).toContain('5 ноября');
        expect(row.querySelector('.duration')?.textContent).toContain('CYCLE_INSIGHTS.DAYS');
        const track = row.querySelector('.strip');
        assert.instanceOf(track, HTMLElement);
        expect(track.style.width).toBe('100%');
        expect(root.querySelector('.next-cycle:not([hidden])')?.textContent).toContain('CYCLE_INSIGHTS.NEXT_CYCLE_HINT');
        const allDates = root.querySelector('header button');
        const addDates = root.querySelector('footer button');
        assert.instanceOf(allDates, HTMLButtonElement);
        assert.instanceOf(addDates, HTMLButtonElement);
        expect(allDates.textContent).toContain('CYCLE_INSIGHTS.ALL_DATES');
        expect(addDates.textContent).toContain('CYCLE_INSIGHTS.ADD_DATES');
        allDates.click();
        expect(history).toHaveBeenCalledOnce();
        expect(add).not.toHaveBeenCalled();
        addDates.click();
        expect(add).toHaveBeenCalledOnce();
    });

    it('offers past dates without inventing a cycle from one start or a future date', () => {
        const { root, add } = render([episode('2026-12-03'), episode('2027-01-01')]);
        expect(root.textContent).toContain('CYCLE_INSIGHTS.NO_CYCLES');
        expect(root.querySelectorAll('.strip')).toHaveLength(0);
        expect(root.querySelector('header button')?.textContent).toContain('CYCLE_INSIGHTS.ALL_DATES');
        const addDates = root.querySelector('footer button');
        assert.instanceOf(addDates, HTMLButtonElement);
        addDates.click();
        expect(add).toHaveBeenCalledOnce();
    });
});

describe('CycleHistoryCardComponent recorded intervals', () => {
    it('pairs adjacent starts, including exclusions, retaining the three latest completed intervals', () => {
        const { root, history } = render([
            episode('2026-08-12'),
            episode('2026-12-03'),
            episode('2026-09-10'),
            { ...episode('2026-10-07'), excludedFromPredictions: true },
            episode('2026-11-05', '2026-11-09'),
        ]);
        const rows = root.querySelectorAll('.history-row');
        const novemberInterval = 28;
        const octoberInterval = 29;
        const septemberInterval = 27;
        const novemberPeriodDays = 5;
        expect([...rows].map(row => row.querySelectorAll('.strip span').length)).toEqual([
            novemberInterval,
            octoberInterval,
            septemberInterval,
        ]);
        expect(requiredItem(rows, 0).textContent).toContain('2 декабря');
        expect(requiredItem(rows, 0).querySelectorAll('.marked')).toHaveLength(novemberPeriodDays);
        expect(requiredItem(rows, 1).textContent).toContain('CYCLE_INSIGHTS.EXCLUDED');
        expect(requiredItem(rows, 2).querySelectorAll('.marked')).toHaveLength(1);
        expect(root.querySelector('.next-cycle:not([hidden])')).toBeNull();
        const allDates = root.querySelector('header button');
        assert.instanceOf(allDates, HTMLButtonElement);
        allDates.click();
        expect(history).toHaveBeenCalledOnce();
    });

    it('uses actual days within an inferred range and ignores skipped days and spotting', () => {
        const inferred = { ...episode('2026-10-10', '2026-10-12'), status: MENSTRUAL_EPISODE_STATUS_INFERRED };
        const { root } = render(
            [inferred, episode('2026-11-07')],
            [bleeding('2026-10-10'), bleeding('2026-10-12'), { ...bleeding('2026-10-13'), type: BLEEDING_TYPE_SPOTTING }],
        );
        const days = root.querySelectorAll('.strip span');
        const intervalDays = 28;
        const expectedMarks = [true, false, true, false];
        expect(days).toHaveLength(intervalDays);
        expect([...days].slice(0, expectedMarks.length).map(day => day.classList.contains('marked'))).toEqual(expectedMarks);
        expect(root.textContent).toContain('CYCLE_INSIGHTS.INFERRED');
    });
});

describe('CycleHistoryCardComponent long intervals', () => {
    it('shows a date range across years without allocating one tile per day of a long gap', () => {
        const { root } = render([episode('2019-01-01'), episode('2026-10-01')]);
        expect(root.textContent).toContain('2019');
        expect(root.textContent).toContain('2026');
        expect(root.textContent).toContain('CYCLE_INSIGHTS.LONG_INTERVAL');
        expect(root.querySelectorAll('.strip span')).toHaveLength(0);
    });
});

it('preserves a confirmed start when an inferred duplicate arrives later and skips malformed bleeding dates', () => {
    const start = episode('2026-11-05');
    const { root } = render([start, { ...start, status: MENSTRUAL_EPISODE_STATUS_INFERRED }, episode('2026-12-03')], [bleeding('invalid')]);
    expect(root.querySelectorAll('.history-row')).toHaveLength(1);
    expect(root.querySelector('.dates')?.textContent).toContain('5 ноября');
});

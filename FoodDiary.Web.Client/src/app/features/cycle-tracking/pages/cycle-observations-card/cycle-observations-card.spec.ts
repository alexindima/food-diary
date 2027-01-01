import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { assert, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import {
    BLEEDING_TYPE_SPOTTING,
    CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS,
    CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS,
    CYCLE_SYMPTOM_CATEGORY_APPETITE,
    CYCLE_SYMPTOM_CATEGORY_CRAVING,
    CYCLE_SYMPTOM_CATEGORY_ENERGY,
    CYCLE_SYMPTOM_CATEGORY_PAIN,
    type CycleSymptomCategory,
    type CycleSymptomEntry,
} from '../../../../shared/models/cycle.data';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { CycleObservationsCardComponent } from './cycle-observations-card';

function symptom(date: string, category: CycleSymptomCategory = CYCLE_SYMPTOM_CATEGORY_CRAVING): CycleSymptomEntry {
    return {
        id: entityId<'cycle-symptom-entry'>(date),
        cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
        date: calendarDate(date),
        category,
        intensity: 4,
        tags: [],
    };
}

const empty = { bleedingEntries: [], symptoms: [], fertilitySignals: [] };

function render(values: object): { fixture: ComponentFixture<CycleObservationsCardComponent>; root: HTMLElement } {
    TestBed.configureTestingModule({ imports: [CycleObservationsCardComponent], providers: [provideTranslateTesting()] });
    const fixture = TestBed.createComponent(CycleObservationsCardComponent);
    fixture.componentRef.setInput('cycle', { ...empty, ...values });
    fixture.componentRef.setInput('today', new Date('2027-01-01T00:00:00'));
    fixture.componentRef.setInput('locale', 'ru-RU');
    fixture.componentRef.setInput('observationsView', { trackedDayCount: 0 });
    fixture.detectChanges();
    const root: unknown = fixture.nativeElement;
    assert.instanceOf(root, HTMLElement);
    return { fixture, root };
}

describe('CycleObservationsCardComponent weekly frequencies', () => {
    it('keeps both years in a compact New Year range and uses the month name within a year', () => {
        const { fixture, root } = render(empty);
        const caption = root.querySelector('header .fd-ui-caption');
        expect(caption?.textContent).toMatch(/26\.12\.26.*01\.01\.27/u);

        fixture.componentRef.setInput('today', new Date('2027-01-10T00:00:00'));
        fixture.detectChanges();
        expect(caption?.textContent).toMatch(/4.*10 января/u);
    });

    it('shows up to three frequency bars without dropping the nutrition action', () => {
        const dates = ['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'];
        const { root } = render({
            symptoms: [
                ...dates.map(date => symptom(date)),
                symptom('2027-01-01', CYCLE_SYMPTOM_CATEGORY_ENERGY),
                symptom('2027-01-01', CYCLE_SYMPTOM_CATEGORY_PAIN),
                symptom('2027-01-01', CYCLE_SYMPTOM_CATEGORY_APPETITE),
            ],
            consents: [{ purpose: CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS, isActive: true }],
        });
        const rows = root.querySelectorAll('.symptom');
        const categoryCount = 3;
        expect(rows).toHaveLength(categoryCount);
        for (const row of rows) {
            expect(row.querySelectorAll('.frequency-track span')).toHaveLength(1);
            expect(row.textContent).toContain('CYCLE_INSIGHTS.FREQUENCY');
        }
        const firstFill = root.querySelector('.frequency-track span');
        assert.instanceOf(firstFill, HTMLSpanElement);
        expect(firstFill.style.width).toBe('100%');
        expect(root.querySelector('.observation-day')).toBeNull();
        expect(root.querySelector('.nutrition button')?.textContent).toContain('CYCLE_INSIGHTS.DETAILS');
    });

    it('counts unique logged days over the last seven calendar dates and ignores private note contents', () => {
        const { root } = render({
            symptoms: [
                symptom('2026-12-25'),
                symptom('2026-12-26'),
                symptom('2026-12-26T00:00:00Z'),
                symptom('2027-01-01'),
                symptom('2026-12-26', CYCLE_SYMPTOM_CATEGORY_PAIN),
                { ...symptom('2026-12-30'), intensity: 0 },
                symptom('2027-01-02'),
            ],
            dayNotes: [{ date: calendarDate('2026-12-29'), notes: 'personal note' }],
        });
        expect(root.textContent).not.toContain('personal note');
        const rows = root.querySelectorAll('.symptom');
        expect(rows).toHaveLength(2);
        expect(requiredItem(rows, 0).textContent).toContain('CYCLE_TRACKING.SYMPTOM_CRAVING');
        const recordedDays = 3;
        const percent = 100;
        const fills = root.querySelectorAll<HTMLSpanElement>('.frequency-track span');
        expect(fills).toHaveLength(2);
        expect(Number.parseFloat(requiredItem(fills, 0).style.width)).toBeCloseTo((2 / recordedDays) * percent);
        expect(Number.parseFloat(requiredItem(fills, 1).style.width)).toBeCloseTo((1 / recordedDays) * percent);
    });

    it('distinguishes a new journal, older entries and a whole week of logs without symptoms', () => {
        const { root, fixture } = render({});
        expect(root.textContent).toContain('CYCLE_INSIGHTS.WEEK_EMPTY');
        expect(root.textContent).toContain('CYCLE_INSIGHTS.LAST_WEEK');
        expect(root.textContent).toContain('CYCLE_INSIGHTS.NO_LOGS');
        fixture.componentRef.setInput('observationsView', { trackedDayCount: 1 });
        fixture.detectChanges();
        expect(root.textContent).toContain('CYCLE_INSIGHTS.NO_RECENT_LOGS');
        const dayNotes = ['2026-12-29', '2026-12-30', '2026-12-31'].map(date => ({ date: calendarDate(date), notes: 'private' }));
        fixture.componentRef.setInput('cycle', { ...empty, dayNotes });
        fixture.detectChanges();
        expect(root.textContent).toContain('CYCLE_INSIGHTS.NO_SYMPTOMS');
        expect(root.textContent).not.toContain('CYCLE_INSIGHTS.WEEK_EMPTY');
        expect(root.textContent).not.toContain('private');
    });
});

describe('CycleObservationsCardComponent journal access', () => {
    it('opens the journal from the heading even when the week is empty, except while a request is pending', () => {
        const { root, fixture } = render({});
        const journal = vi.fn();
        fixture.componentInstance.journalRequested.subscribe(journal);
        const button = root.querySelector('header [data-tour-id="cycle-tracking-history"] button');
        assert.instanceOf(button, HTMLButtonElement);
        expect(button.textContent).toContain('CYCLE_JOURNAL.JOURNAL');
        expect(button.getAttribute('aria-haspopup')).toBe('dialog');
        button.click();
        expect(journal).toHaveBeenCalledOnce();
        fixture.componentRef.setInput('pending', true);
        fixture.detectChanges();
        expect(button.disabled).toBe(true);
        button.click();
        expect(journal).toHaveBeenCalledOnce();
    });
});

describe('CycleObservationsCardComponent dated previews', () => {
    it('lists two days newest first, without exposing note text or counting duplicate symptoms', () => {
        const { root, fixture } = render({
            symptoms: [symptom('2026-12-26'), symptom('2026-12-26T00:00:00Z'), symptom('2026-12-26', CYCLE_SYMPTOM_CATEGORY_ENERGY)],
            dayNotes: [{ date: calendarDate('2027-01-01'), notes: 'personal note' }],
        });
        const select = vi.fn();
        fixture.componentInstance.dateSelected.subscribe(select);
        const buttons = root.querySelectorAll('.observation-day button');
        expect(buttons).toHaveLength(2);
        const latest = requiredItem(buttons, 0);
        const previous = requiredItem(buttons, 1);
        assert.instanceOf(latest, HTMLButtonElement);
        assert.instanceOf(previous, HTMLButtonElement);
        expect(latest.querySelector('time')?.dateTime).toBe('2027-01-01');
        expect(latest.textContent).toContain('CYCLE_INSIGHTS.NOTE');
        expect(root.textContent).not.toContain('personal note');
        expect(previous.textContent).toContain('CYCLE_TRACKING.SYMPTOM_CRAVING · CYCLE_JOURNAL.FATIGUE');
        expect(previous.textContent).not.toContain('CYCLE_INSIGHTS.MORE');
        expect(root.querySelector('.frequency-track')).toBeNull();
        previous.click();
        expect(select).toHaveBeenCalledWith('2026-12-26');
        fixture.componentRef.setInput('pending', true);
        fixture.detectChanges();
        expect(latest.disabled).toBe(true);
        latest.click();
        expect(select).toHaveBeenCalledOnce();
    });

    it('shows spotting and only includes private signals with active consent', () => {
        const date = calendarDate('2027-01-01');
        const cycle = {
            ...empty,
            bleedingEntries: [{ date, type: BLEEDING_TYPE_SPOTTING }],
            dayNotes: [{ date: calendarDate('2026-12-29'), notes: '  ' }],
            fertilitySignals: [{ date: calendarDate('2026-12-31') }],
        };
        const { fixture, root } = render(cycle);
        expect(root.querySelectorAll('.observation-day')).toHaveLength(1);
        expect(root.textContent).toContain('CYCLE_TRACKING.BADGE_SPOTTING');
        expect(root.textContent).not.toContain('CYCLE_TRACKING.FERTILITY_TITLE');
        fixture.componentRef.setInput('cycle', {
            ...cycle,
            consents: [{ purpose: CYCLE_CONSENT_PURPOSE_FERTILITY_SIGNALS, isActive: true }],
        });
        fixture.detectChanges();
        expect(root.querySelectorAll('.observation-day')).toHaveLength(2);
        expect(root.textContent).toContain('CYCLE_TRACKING.FERTILITY_TITLE');
    });

    it('updates one day, two days and the frequency summary when the third entry is added or removed', () => {
        const entries = [symptom('2026-12-26'), symptom('2026-12-27'), symptom('2026-12-28')];
        const { root, fixture } = render({
            symptoms: [
                requiredItem(entries, 0),
                symptom('2026-12-26', CYCLE_SYMPTOM_CATEGORY_PAIN),
                symptom('2026-12-26', CYCLE_SYMPTOM_CATEGORY_ENERGY),
            ],
        });
        expect(root.querySelectorAll('.observation-day')).toHaveLength(1);
        expect(root.textContent).toContain('CYCLE_INSIGHTS.MORE');
        for (const count of [2, entries.length, 2]) {
            fixture.componentRef.setInput('cycle', { ...empty, symptoms: entries.slice(0, count) });
            fixture.detectChanges();
            expect(root.querySelectorAll('.observation-day')).toHaveLength(count === 2 ? 2 : 0);
            expect(root.querySelectorAll('.frequency-track')).toHaveLength(count === entries.length ? 1 : 0);
        }
    });
});

describe('CycleObservationsCardComponent nutrition', () => {
    it('shows nutrition details only with active consent, even when stale summary data persists', () => {
        const consent = { purpose: CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS, isActive: true };
        const { root, fixture } = render({ consents: [consent] });
        const details = vi.fn();
        fixture.componentInstance.nutritionRequested.subscribe(details);
        expect(root.textContent).toContain('CYCLE_INSIGHTS.NUTRITION_ON');
        fixture.componentRef.setInput('nutritionSummary', { hasEnoughNutritionData: false });
        fixture.detectChanges();
        expect(root.textContent).toContain('CYCLE_INSIGHTS.NUTRITION_LIMITED');
        fixture.componentRef.setInput('nutritionSummary', { hasEnoughNutritionData: true, daysWithMeals: 12 });
        fixture.detectChanges();
        expect(root.textContent).toContain('CYCLE_INSIGHTS.NUTRITION_READY');
        const button = root.querySelector('.nutrition button');
        assert.instanceOf(button, HTMLButtonElement);
        button.click();
        expect(details).toHaveBeenCalledOnce();
        fixture.componentRef.setInput('cycle', { ...empty, consents: [{ ...consent, isActive: false }] });
        fixture.detectChanges();
        expect(root.querySelector('.nutrition')).toBeNull();
        expect(root.textContent).not.toContain('CYCLE_INSIGHTS.NUTRITION_READY');
        expect(root.querySelector('header button')?.textContent).toContain('CYCLE_JOURNAL.JOURNAL');
    });
});

it('keeps an unrecognized API symptom in the weekly count under Other', () => {
    const { root } = render({ symptoms: [{ ...symptom('2026-12-29'), category: 999 }] });
    expect(root.textContent).toContain('CYCLE_TRACKING.SYMPTOM_OTHER');
});

import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { MeasurementSystemService } from '../../../shared/measurements/measurement-system.service';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { WaistEntry } from '../../../shared/models/waist-entry.data';
import type { WeightEntry } from '../../../shared/models/weight-entry.data';
import { MeasurementHistoryCalendarComponent } from './measurement-history-calendar';

const TODAY = '2026-12-26';
const PRIOR = '2026-11-29';
const FIRST = '2026-12-01';
const LATEST = '2026-12-22';
const DECEMBER_DAYS = 31;
const LEAP_FEBRUARY_DAYS = 29;
const PRIOR_KG = 74;
const FIRST_KG = 76.2;
const LATEST_KG = 75;
const FIRST_CM = 89.12;
const LATEST_CM = 82.1;

describe('MeasurementHistoryCalendarComponent', () => {
    it('keeps a Monday-first interactive calendar for empty months with the profile day as the upper bound', () => {
        const { root, component, button, fixture } = setup([]);
        const selectDate = vi.fn();
        const shiftMonth = vi.fn();
        const showAll = vi.fn();
        component.selectDate.subscribe(selectDate);
        component.shiftMonth.subscribe(shiftMonth);
        component.showAll.subscribe(showAll);

        expect(root.querySelector('.calendar__weekday')?.textContent).toBe('Mon');
        expect(root.querySelectorAll('[data-date]')).toHaveLength(DECEMBER_DAYS);
        expect(button('[data-date="2026-12-01"]').style.gridColumnStart).toBe('2');
        expect(button('[aria-current="date"]').dataset['date']).toBe(TODAY);
        expect(root.textContent).toContain('MEASUREMENT_HISTORY.CALENDAR_EMPTY');
        button('[aria-current="date"]').click();
        button('[data-date="2026-12-27"]').click();
        expect(selectDate).toHaveBeenCalledExactlyOnceWith(TODAY);
        button('[aria-label="CALENDAR.NEXT_MONTH"]').click();
        button('[aria-label="CALENDAR.PREVIOUS_MONTH"]').click();
        expect(shiftMonth).toHaveBeenCalledExactlyOnceWith(-1);
        button('.calendar__heading button').click();
        expect(showAll).toHaveBeenCalledOnce();

        fixture.componentRef.setInput('month', '2024-02-01');
        fixture.detectChanges();
        expect(root.querySelectorAll('[data-date]')).toHaveLength(LEAP_FEBRUARY_DAYS);
        button('[aria-label="CALENDAR.NEXT_MONTH"]').click();
        expect(shiftMonth).toHaveBeenLastCalledWith(1);
    });

    it('compares the active measurement with its actual predecessor, even across a month boundary', () => {
        const { root, fixture, component, button } = setup([entry(LATEST, LATEST_KG), entry(PRIOR, PRIOR_KG), entry(FIRST, FIRST_KG)]);
        const selectDate = vi.fn();
        component.selectDate.subscribe(selectDate);
        const first = button('[data-date="2026-12-01"]');
        expect(first.textContent).toContain('76.2');
        expect(first.getAttribute('aria-label')).toContain('MEASUREMENT_HISTORY.EDIT');
        first.click();
        expect(selectDate).toHaveBeenCalledWith(FIRST);
        expect(root.querySelector('.calendar__delta')?.textContent).toContain('−1.2');

        fixture.componentRef.setInput('highlightedDate', FIRST);
        fixture.detectChanges();
        expect(root.querySelector('.calendar__delta')?.textContent).toContain('+2.2');
        expect(first.classList.contains('calendar__day--active')).toBe(true);

        fixture.componentRef.setInput('highlightedDate', PRIOR);
        fixture.detectChanges();
        expect(root.querySelector('.calendar__date')?.textContent).toContain('December 22');
        expect(root.querySelector('.calendar__delta')?.textContent).toContain('−1.2');
    });

    it('separates no prior measurement from unchanged weight and updates pounds and language in place', () => {
        const { root, fixture } = setup([entry(FIRST, LATEST_KG), entry(LATEST, LATEST_KG)]);
        expect(root.querySelector('.calendar__delta')?.textContent).toContain('0 GENERAL.UNITS.KG');
        TestBed.inject(MeasurementSystemService).setSystem('imperial');
        TestBed.inject(TranslateService).use('ru');
        fixture.componentRef.setInput('highlightedDate', FIRST);
        fixture.detectChanges();
        expect(root.querySelector('.calendar__summary')?.textContent).toContain('165,35 GENERAL.UNITS.LB');
        expect(root.querySelector('.calendar__day--active strong')?.textContent).toBe('165,35');
        expect(root.querySelector('.calendar__delta')?.textContent).toContain('MEASUREMENT_HISTORY.CALENDAR_FIRST');
        expect(root.querySelector('.calendar__date')?.textContent).toContain('1 декабря');
    });
});

describe('Waist calendar', () => {
    it('displays centimetres, then inches, with the previous measurement delta in the same unit', () => {
        const { root, fixture, button } = setup([waist(LATEST, LATEST_CM), waist(PRIOR, FIRST_CM)], 'waist');
        const latest = button('[data-date="2026-12-22"]');
        expect(latest.getAttribute('aria-label')).toContain('82.1 GENERAL.UNITS.CM, MEASUREMENT_HISTORY.EDIT');
        expect(root.querySelector('.calendar__delta')?.textContent).toContain('−7.02 GENERAL.UNITS.CM');
        TestBed.inject(MeasurementSystemService).setSystem('imperial');
        TestBed.inject(TranslateService).use('ru');
        fixture.detectChanges();
        expect(latest.querySelector('strong')?.textContent).toBe('32,32');
        expect(latest.getAttribute('aria-label')).toContain('32,32 GENERAL.UNITS.IN');
        expect(root.querySelector('.calendar__summary strong')?.textContent).toContain('32,32 GENERAL.UNITS.IN');
        expect(root.querySelector('.calendar__delta')?.textContent).toContain('−2,76 GENERAL.UNITS.IN');
        expect(root.querySelector('.calendar__date')?.textContent).toContain('22 декабря');
    });

    it('uses the profile day for waist actions, including after midnight', () => {
        const { component, fixture, button } = setup([waist(FIRST, FIRST_CM)], 'waist');
        const selectDate = vi.fn();
        component.selectDate.subscribe(selectDate);
        const first = button('[data-date="2026-12-01"]');
        expect(first.textContent).toContain('89.12');
        first.click();
        expect(selectDate).toHaveBeenLastCalledWith(FIRST);
        const tomorrow = button('[data-date="2026-12-27"]');
        expect(tomorrow.disabled).toBe(true);
        fixture.componentRef.setInput('today', '2026-12-27');
        fixture.detectChanges();
        expect(tomorrow.disabled).toBe(false);
        expect(tomorrow.getAttribute('aria-current')).toBe('date');
        expect(tomorrow.getAttribute('aria-label')).toContain('MEASUREMENT_HISTORY.QUICK_ADD');
        tomorrow.click();
        expect(selectDate).toHaveBeenLastCalledWith('2026-12-27');
    });
});

describe('Measurement calendar interaction states', () => {
    it('syncs the chart on pointer and keyboard preview and keeps the grid a single tab stop', () => {
        const { root, fixture, button, component } = setup([entry(FIRST, FIRST_KG), entry(LATEST, LATEST_KG)]);
        const highlightDate = vi.fn();
        component.highlightDate.subscribe(highlightDate);
        const first = button('[data-date="2026-12-01"]');
        first.dispatchEvent(new Event('pointerenter'));
        expect(highlightDate).toHaveBeenLastCalledWith(FIRST);
        first.dispatchEvent(new Event('pointerleave'));
        expect(highlightDate).toHaveBeenLastCalledWith(null);
        const last = button('[data-date][tabindex="0"]');
        last.focus();
        expect(highlightDate).toHaveBeenLastCalledWith(LATEST);
        last.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
        fixture.detectChanges();
        expect(root.querySelectorAll('[data-date][tabindex="0"]')).toHaveLength(1);
        expect(button('[data-date][tabindex="0"]').dataset['date']).toBe('2026-12-15');
        expect(highlightDate).toHaveBeenLastCalledWith(null);
    });

    it('reserves the same dates on first load and blocks edits during refresh or load failure', () => {
        const { root, fixture, component, button } = setup([entry(LATEST, LATEST_KG)]);
        const retry = vi.fn();
        component.retry.subscribe(retry);
        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        expect(root.querySelector('.calendar__days fd-skeleton')).toBeInstanceOf(HTMLElement);
        expect(root.querySelector('button')).toBeNull();

        fixture.componentRef.setInput('isLoading', false);
        fixture.componentRef.setInput('isRefreshing', true);
        fixture.detectChanges();
        const latest = button('[data-date="2026-12-22"]');
        expect(latest.textContent).toContain('75');
        expect(latest.disabled).toBe(true);
        expect(root.querySelector('fd-ui-loader')).toBeInstanceOf(HTMLElement);

        fixture.componentRef.setInput('isRefreshing', false);
        fixture.componentRef.setInput('hasError', true);
        fixture.detectChanges();
        expect(latest.disabled).toBe(true);
        button('.calendar__summary button').click();
        expect(retry).toHaveBeenCalledOnce();
    });
});

function setup(
    entries: WeightEntry[] | WaistEntry[],
    metric: 'weight' | 'waist' = 'weight',
): {
    fixture: ComponentFixture<MeasurementHistoryCalendarComponent>;
    root: HTMLElement;
    component: MeasurementHistoryCalendarComponent;
    button: (selector: string) => HTMLButtonElement;
} {
    TestBed.configureTestingModule({
        imports: [MeasurementHistoryCalendarComponent],
        providers: [provideTranslateTesting({ lang: 'en' })],
    });
    const fixture = TestBed.createComponent(MeasurementHistoryCalendarComponent);
    fixture.componentRef.setInput('metric', metric);
    fixture.componentRef.setInput('today', TODAY);
    fixture.componentRef.setInput('month', TODAY);
    fixture.componentRef.setInput('entries', entries);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (selector: string): HTMLButtonElement => requiredItem(root.querySelectorAll<HTMLButtonElement>(selector), 0);
    return { fixture, root, component: fixture.componentInstance, button };
}

function entry(day: string, weightKg: number): WeightEntry {
    return {
        id: entityId<'weight-entry'>(day),
        userId: entityId<'user'>('user'),
        revision: 'revision',
        date: calendarDate(`${day}T00:00:00Z`),
        weightKg,
    };
}

function waist(day: string, circumferenceCm: number): WaistEntry {
    return {
        id: entityId<'waist-entry'>(day),
        userId: entityId<'user'>('user'),
        revision: 'revision',
        date: calendarDate(day),
        circumferenceCm,
    };
}

it('leaves focus in place for other keys, a missing previous day and a future date', () => {
    const { button } = setup([entry(FIRST, FIRST_KG), entry(LATEST, LATEST_KG)]);
    const first = button('[data-date="2026-12-01"]');
    first.focus();
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    expect(document.activeElement).toBe(first);
    const last = button(`[data-date="${TODAY}"]`);
    last.focus();
    last.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(document.activeElement).toBe(last);
});

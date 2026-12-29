import { OverlayContainer } from '@angular/cdk/overlay';
import { afterNextRender, getDebugNode } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../src/testing/required-item';
import { provideTranslateTesting } from '../../../../../src/testing/translate-testing.module';
import { FdUiCalendarComponent } from '../calendar/fd-ui-calendar';
import { fdUiStartOfLocalWeek } from '../date/fd-ui-date.utils';
import { FdUiWeekPickerComponent } from './fd-ui-week-picker';

const TEST_YEAR = 2026;
const AUGUST_INDEX = 7;
const CURRENT_WEEK_DAY = 10;
const PREVIOUS_WEEK_DAY = 3;
const NEXT_WEEK_DAY = 17;
const PAST_WEEK = new Date('2026-07-06T00:00:00');

describe('Calendar controls at local midnight', () => {
    it('updates today and unlocks the next week without moving the selection', () => {
        const UNTIL_MIDNIGHT_MS = 1_000;
        vi.useFakeTimers();
        try {
            vi.setSystemTime(new Date('2026-03-29T23:59:59'));
            TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
            const picker = TestBed.createComponent(FdUiWeekPickerComponent);
            const calendar = TestBed.createComponent(FdUiCalendarComponent);
            const selected = picker.componentInstance.value();
            const today = (): string | undefined =>
                calendar.componentInstance['weeks']()
                    .flat()
                    .find(cell => cell.isToday)?.iso;
            expect(today()).toBe('2026-03-29');
            expect(picker.componentInstance['nextDisabled']()).toBe(true);
            vi.advanceTimersByTime(UNTIL_MIDNIGHT_MS);
            expect(today()).toBe('2026-03-30');
            expect(picker.componentInstance.value()).toEqual(selected);
            expect(picker.componentInstance['nextDisabled']()).toBe(false);
            picker.componentRef.setInput('max', selected);
            expect(picker.componentInstance['nextDisabled']()).toBe(true);
            picker.componentRef.setInput('max', null);
            expect(picker.componentInstance['nextDisabled']()).toBe(false);
        } finally {
            TestBed.resetTestingModule();
            vi.useRealTimers();
        }
    });
});

describe('FdUiWeekPickerComponent', () => {
    let fixture: ComponentFixture<FdUiWeekPickerComponent>;
    let component: FdUiWeekPickerComponent;
    let overlayContainer: OverlayContainer;
    const host = (): HTMLElement => fixture.nativeElement as HTMLElement;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [FdUiWeekPickerComponent],
            providers: [provideTranslateTesting()],
        }).compileComponents();
        fixture = TestBed.createComponent(FdUiWeekPickerComponent);
        component = fixture.componentInstance;
        overlayContainer = TestBed.inject(OverlayContainer);
        component.value.set(new Date(TEST_YEAR, AUGUST_INDEX, CURRENT_WEEK_DAY));
        fixture.componentRef.setInput('min', new Date(TEST_YEAR, AUGUST_INDEX, PREVIOUS_WEEK_DAY));
        fixture.componentRef.setInput('max', new Date(TEST_YEAR, AUGUST_INDEX, CURRENT_WEEK_DAY));
        fixture.detectChanges();
    });

    it('normalizes values and navigates between weeks inside min and max', () => {
        component['selectPreviousWeek']();
        expect(component.value().getDate()).toBe(PREVIOUS_WEEK_DAY);

        component['selectNextWeek']();
        expect(component.value().getDate()).toBe(CURRENT_WEEK_DAY);

        component['selectNextWeek']();
        expect(component.value().getDate()).not.toBe(NEXT_WEEK_DAY);
    });

    it('disables navigation controls at range boundaries', () => {
        const buttons = host().querySelectorAll<HTMLButtonElement>('button');
        expect(requiredItem(buttons, 0).disabled).toBe(false);
        expect(requiredItem(buttons, 2).disabled).toBe(true);
    });

    it.each([
        ['en-US', /^August 10\s*[–-]\s*16$/],
        ['ru-RU', /^10\s*[–-]\s*16 августа$/],
    ])('formats a same-month range in %s date order', (locale, expected) => {
        fixture.componentRef.setInput('locale', locale);
        fixture.detectChanges();
        const label = host().querySelector('.fd-ui-week-picker__trigger-copy strong');
        expect(label?.textContent.trim()).toMatch(expected);
    });

    it('shortens the month and suppresses the second line in compact mode for the profile week', () => {
        fixture.componentRef.setInput('today', new Date('2026-08-16T22:00:00'));
        fixture.componentRef.setInput('locale', 'en-US');
        fixture.detectChanges();
        const copy = host().querySelector('.fd-ui-week-picker__trigger-copy');
        expect(copy?.querySelector('small')?.textContent.trim()).toBe('Current week');

        fixture.componentRef.setInput('compact', true);
        fixture.detectChanges();
        expect(copy?.querySelector('strong')?.textContent.trim()).toMatch(/^Aug 10\s*[–-]\s*16$/);
        expect(copy?.querySelector('small')).toBeNull();
    });

    it('uses the supplied day for the navigation limit and return-to-current-week action', () => {
        fixture.componentRef.setInput('max', undefined);
        fixture.componentRef.setInput('today', new Date('2026-08-16T23:59:59'));
        fixture.detectChanges();
        const next = host().querySelector<HTMLButtonElement>('button[aria-label="Next week"]');
        expect(next?.disabled).toBe(true);

        fixture.componentRef.setInput('today', new Date('2026-08-17T00:00:00'));
        fixture.detectChanges();
        expect(next?.disabled).toBe(false);
        expect(component.value().getDate()).toBe(CURRENT_WEEK_DAY);
        const panel = openCalendar(fixture);
        const returnButton = [...panel.querySelectorAll('button')].find(button => button.textContent.includes('Return to current week'));
        returnButton?.click();
        fixture.detectChanges();
        expect(component.value()).toEqual(new Date(TEST_YEAR, AUGUST_INDEX, NEXT_WEEK_DAY));
        expect(next?.disabled).toBe(true);
        expect(panel.isConnected).toBe(false);
    });

    it('opens the reusable week calendar and closes after selection', () => {
        component['open']();
        fixture.detectChanges();

        expect(overlayContainer.getContainerElement().querySelector('.fd-ui-week-picker__panel')).not.toBeNull();

        component['onCalendarSelect'](new Date(TEST_YEAR, AUGUST_INDEX, PREVIOUS_WEEK_DAY));
        fixture.detectChanges();

        expect(component.value().getDate()).toBe(PREVIOUS_WEEK_DAY);
        expect(overlayContainer.getContainerElement().querySelector('.fd-ui-week-picker__panel')).toBeNull();
    });
});

function openCalendar(fixture: ComponentFixture<FdUiWeekPickerComponent>): HTMLElement {
    const trigger = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[aria-label="Choose a week"]');
    trigger?.click();
    fixture.detectChanges();
    const overlay = TestBed.inject(OverlayContainer).getContainerElement();
    const panel = overlay.querySelector<HTMLElement>('.fd-ui-week-picker__panel');
    if (panel === null) {
        throw new Error('Expected a rendered week picker panel');
    }
    return panel;
}

async function setupPastWeekAsync(): Promise<ComponentFixture<FdUiWeekPickerComponent>> {
    await TestBed.configureTestingModule({ providers: [provideTranslateTesting()] }).compileComponents();
    const fixture = TestBed.createComponent(FdUiWeekPickerComponent);
    fixture.componentRef.setInput('value', PAST_WEEK);
    fixture.componentRef.setInput('max', new Date('2026-08-10T00:00:00'));
    fixture.detectChanges();
    return fixture;
}

describe('FdUiWeekPickerComponent overlay month and current week', () => {
    let fixture: ComponentFixture<FdUiWeekPickerComponent>;
    beforeEach(async () => {
        fixture = await setupPastWeekAsync();
    });

    it.each([
        ['ru-RU', '28 дек. – 3 янв.'],
        ['en-US', 'Dec 28 – Jan 3'],
    ])('keeps a compact New Year range and describes both years in %s', (locale, label) => {
        fixture.componentRef.setInput('value', new Date('2026-12-28T00:00:00'));
        fixture.componentRef.setInput('max', null);
        fixture.componentRef.setInput('locale', locale);
        fixture.componentRef.setInput('compact', true);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const trigger = requiredItem(host.querySelectorAll('.fd-ui-week-picker__trigger button'), 0);
        expect(trigger.querySelector('strong')?.textContent.trim()).toBe(label);
        const description = requiredItem(host.querySelectorAll('span[hidden][id]'), 0);
        expect(trigger.getAttribute('aria-describedby')).toBe(description.id);
        expect(description.textContent).toMatch(/2026.*2027/);
    });

    it('moves across months without selecting a week and closes with Escape after an unrelated key', () => {
        const panel = openCalendar(fixture);
        panel.querySelector<HTMLButtonElement>('button[aria-label="CALENDAR.NEXT_MONTH"]')?.click();
        fixture.detectChanges();
        expect(panel.querySelector('.fd-ui-calendar__title')?.textContent.trim()).toBe('August 2026');
        const cell = panel.querySelector<HTMLButtonElement>('[data-date="2026-08-10"]');
        cell?.focus();
        cell?.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        fixture.detectChanges();
        expect(panel.isConnected).toBe(true);

        const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        cell?.dispatchEvent(escape);
        fixture.detectChanges();

        expect(panel.isConnected).toBe(false);
        expect(escape.defaultPrevented).toBe(true);
        expect(fixture.componentInstance.value()).toEqual(PAST_WEEK);
    });

    it('returns to the current week from inside the calendar and emits a Monday', () => {
        const additional = TestBed.createComponent(FdUiWeekPickerComponent);
        additional.componentRef.setInput('value', PAST_WEEK);
        additional.detectChanges();
        const host = additional.nativeElement as HTMLElement;
        const changed = vi.fn();
        additional.componentInstance.value.subscribe(changed);
        host.querySelector<HTMLButtonElement>('button[aria-label="Choose a week"]')?.click();
        additional.detectChanges();
        const overlay = TestBed.inject(OverlayContainer).getContainerElement();
        const returnButton = [...overlay.querySelectorAll('button')].find(button => button.textContent.includes('Return to current week'));
        expect(returnButton).toBeDefined();
        returnButton?.click();
        additional.detectChanges();

        expect(host.querySelector('small')?.textContent.trim()).toBe('Current week');
        expect(changed).toHaveBeenCalledExactlyOnceWith(fdUiStartOfLocalWeek(new Date()));
        expect(additional.componentInstance.value().getDay()).toBe(1);
        expect(overlay.querySelector('.fd-ui-week-picker__panel')).toBeNull();
    });

    it('keeps the week selection and calendar open when the embedded model is reset', () => {
        const panel = openCalendar(fixture);
        const renderedCalendar = panel.querySelector('fd-ui-calendar');
        if (renderedCalendar === null) {
            throw new Error('Expected an embedded calendar');
        }
        const calendar = getDebugNode(renderedCalendar)?.injector.get(FdUiCalendarComponent);
        expect(calendar).toBeDefined();
        calendar?.displayMonth.set(null);
        calendar?.value.set(null);
        fixture.detectChanges();

        expect(panel.isConnected).toBe(true);
        expect(fixture.componentInstance.value()).toEqual(PAST_WEEK);
    });
});

describe('FdUiWeekPickerComponent focus during calendar attachment', () => {
    it('focuses the dialog when the selected week is outside the allowed range', async () => {
        const fixture = await setupPastWeekAsync();
        fixture.componentRef.setInput('min', new Date('2026-08-03T00:00:00'));
        fixture.detectChanges();

        const panel = openCalendar(fixture);

        expect(panel.querySelector('[role="gridcell"][tabindex="0"]:disabled')).not.toBeNull();
        expect(document.activeElement).toBe(panel);
        expect(fixture.componentInstance.value()).toEqual(PAST_WEEK);
    });

    it('preserves a focus move made by the host during calendar attachment', async () => {
        const fixture = await setupPastWeekAsync();
        const outside = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[aria-label="Previous week"]');
        if (outside === null) {
            throw new Error('Expected a focusable week navigation button');
        }
        TestBed.runInInjectionContext(() =>
            afterNextRender({
                write: () => {
                    outside.focus();
                },
            }),
        );

        const panel = openCalendar(fixture);

        expect(panel.isConnected).toBe(true);
        expect(document.activeElement).toBe(outside);
    });
});

describe('FdUiWeekPickerComponent launcher focus', () => {
    it.each(['Escape', 'selection', 'outside focus'])('opens a named dialog and preserves focus ownership on %s', async action => {
        await TestBed.configureTestingModule({ providers: [provideTranslateTesting()] }).compileComponents();
        const fixture = TestBed.createComponent(FdUiWeekPickerComponent);
        fixture.componentRef.setInput('value', new Date('2026-07-06T00:00:00'));
        fixture.componentRef.setInput('max', new Date('2026-08-10T00:00:00'));
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const launcher = host.querySelector<HTMLButtonElement>('button[aria-label="Choose a week"]');
        const outside = host.querySelector<HTMLButtonElement>('button[aria-label="Previous week"]');
        if (launcher === null || outside === null) {
            throw new Error('Expected the week picker controls');
        }
        expect(launcher.getAttribute('aria-expanded')).toBe('false');
        launcher.focus();
        launcher.click();
        fixture.detectChanges();
        await fixture.whenStable();

        const panel = TestBed.inject(OverlayContainer).getContainerElement().querySelector<HTMLElement>('[role="dialog"]');
        if (panel === null) {
            throw new Error('Expected a week picker dialog');
        }
        const cell = panel.querySelector<HTMLButtonElement>('[data-date="2026-07-06"][tabindex="0"]');
        if (cell === null) {
            throw new Error('Expected the active week');
        }
        expect(panel.getAttribute('aria-label')).toBe('Choose a week');
        expect(launcher.getAttribute('aria-expanded')).toBe('true');
        expect(launcher.getAttribute('aria-controls')).toBe(panel.id);
        expect(document.activeElement).toBe(cell);

        if (action === 'selection') {
            cell.click();
        } else {
            if (action === 'outside focus') {
                outside.focus();
            }
            cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        }
        fixture.detectChanges();
        expect(launcher.getAttribute('aria-expanded')).toBe('false');
        expect(panel.isConnected).toBe(false);
        expect(document.activeElement).toBe(action === 'outside focus' ? outside : launcher);
    });
});

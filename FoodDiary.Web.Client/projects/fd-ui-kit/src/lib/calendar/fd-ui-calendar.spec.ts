import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../../src/testing/async-testing';
import { requiredItem } from '../../../../../src/testing/required-item';
import { provideTranslateTesting } from '../../../../../src/testing/translate-testing.module';
import { FdUiCalendarComponent } from './fd-ui-calendar';

const TEST_YEAR = 2025;
const MARCH_INDEX = 2;
const APRIL_INDEX = 3;
const CALENDAR_WEEKS_COUNT = 6;
const CALENDAR_DAYS_COUNT = 42;
const WEEK_DAYS_COUNT = 7;
const MIN_DAY = 10;
const TEST_DAY = 15;
const MAX_DAY = 20;
const MARCH_DATE = new Date(TEST_YEAR, MARCH_INDEX, TEST_DAY);
const BIRTH_YEAR = 1990;
const BEFORE_BIRTH_YEAR = BIRTH_YEAR - 1;

let component: FdUiCalendarComponent;
let fixture: ComponentFixture<FdUiCalendarComponent>;

const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
const requireElement = (selector: string): HTMLElement => {
    const element = host().querySelector<HTMLElement>(selector);
    if (element === null) {
        throw new Error(`Expected element ${selector} to exist.`);
    }

    return element;
};

describe('FdUiCalendarComponent', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [FdUiCalendarComponent],
            providers: [provideTranslateTesting()],
        }).compileComponents();

        fixture = TestBed.createComponent(FdUiCalendarComponent);
        component = fixture.componentInstance;
        component.displayMonth.set(MARCH_DATE);
        fixture.detectChanges();
    });

    it('chooses the earlier of the selectable date and the navigation bound', () => {
        fixture.componentRef.setInput('max', new Date(TEST_YEAR, MARCH_INDEX, MAX_DAY));
        fixture.componentRef.setInput('latestSelectableDate', MARCH_DATE);
        fixture.detectChanges();
        const last = (): HTMLElement => requireElement('[data-date="2025-03-20"]');
        expect(last().matches(':disabled')).toBe(true);
        expect(requireElement('[data-date="2025-03-15"]').matches(':disabled')).toBe(false);
        fixture.componentRef.setInput('latestSelectableDate', new Date(TEST_YEAR, APRIL_INDEX, TEST_DAY));
        fixture.detectChanges();
        expect(last().matches(':disabled')).toBe(false);
        expect(requireElement('[data-date="2025-03-21"]').matches(':disabled')).toBe(true);
    });

    it('marks the profile day and allows looking ahead without selecting a future date', () => {
        fixture.componentRef.setInput('referenceToday', MARCH_DATE);
        fixture.componentRef.setInput('latestSelectableDate', MARCH_DATE);
        fixture.componentRef.setInput('displayMonth', MARCH_DATE);
        fixture.detectChanges();
        expect(component['today']()).toEqual(MARCH_DATE);
        expect(component['nextMonthDisabled']()).toBe(false);
        const selected = vi.fn();
        component.dateSelected.subscribe(selected);
        component['showNextMonth']();
        fixture.detectChanges();
        expect(requireElement('[data-date="2025-04-15"]').matches(':disabled')).toBe(true);
        component['selectDate'](new Date(TEST_YEAR, APRIL_INDEX, TEST_DAY));
        expect(selected).not.toHaveBeenCalled();
    });

    it('jumps to a birth year without changing the selected date until a day is chosen', () => {
        fixture.componentRef.setInput('allowYearSelection', true);
        fixture.componentRef.setInput('max', new Date(TEST_YEAR, MARCH_INDEX, MAX_DAY));
        component.value.set(MARCH_DATE);
        fixture.detectChanges();
        expect(host().querySelector('fd-ui-select')).not.toBeNull();
        expect(component['yearOptions']().some(option => option.value === BIRTH_YEAR)).toBe(true);
        expect(component['yearOptions']().some(option => option.value > TEST_YEAR)).toBe(false);
        component['onYearChange'](BIRTH_YEAR);
        fixture.detectChanges();
        expect(component.displayMonth()?.getFullYear()).toBe(BIRTH_YEAR);
        expect(component.displayMonth()?.getMonth()).toBe(MARCH_INDEX);
        expect(component.value()).toEqual(MARCH_DATE);
        const day = host().querySelector<HTMLButtonElement>('[data-date="1990-03-15"]');
        day?.click();
        expect(component.value()).toEqual(new Date(BIRTH_YEAR, MARCH_INDEX, TEST_DAY));
    });

    it('keeps year selection inside bounds and leaves one keyboard target in a bounded month', () => {
        fixture.componentRef.setInput('allowYearSelection', true);
        fixture.componentRef.setInput('min', new Date(BIRTH_YEAR, MARCH_INDEX, MIN_DAY));
        fixture.componentRef.setInput('max', new Date(TEST_YEAR, MARCH_INDEX, MAX_DAY));
        fixture.detectChanges();
        component['onYearChange'](BEFORE_BIRTH_YEAR);
        expect(component.displayMonth()?.getFullYear()).toBe(TEST_YEAR);
        component['showNextMonth']();
        fixture.detectChanges();
        expect(component.displayMonth()?.getMonth()).toBe(MARCH_INDEX);
        expect(component['nextMonthDisabled']()).toBe(true);
        component['onYearChange'](BIRTH_YEAR);
        fixture.detectChanges();
        expect(component['previousMonthDisabled']()).toBe(true);
        expect(host().querySelectorAll('button[data-date][tabindex="0"]:not([disabled])')).toHaveLength(1);
        expect(component.value()).toBeNull();
    });

    registerMonthGridTests();
    registerRenderTests();
    registerSelectionTests();
    registerNavigationTests();
    registerWeekSelectionTests();
    registerCalendarFallbackTests();
    registerKeyboardContractTests();
});

function registerMonthGridTests(): void {
    it('shows only visible month dates and the necessary rows in the month grid', () => {
        const aprilDays = 30;
        const aprilWeeks = 5;
        fixture.componentRef.setInput('appearance', 'month-grid');
        component.displayMonth.set(new Date(TEST_YEAR, APRIL_INDEX, TEST_DAY));
        fixture.detectChanges();
        expect(requireElement('.fd-ui-calendar').classList).toContain('fd-ui-calendar--month-grid');
        expect(host().querySelectorAll('.fd-ui-calendar__week')).toHaveLength(aprilWeeks);
        expect(host().querySelectorAll('[data-date]')).toHaveLength(aprilDays);
        expect(host().querySelector('[data-date="2025-03-31"]')).toBeNull();
        expect(host().querySelector('[data-date="2025-05-01"]')).toBeNull();
        fixture.componentRef.setInput('appearance', 'embedded');
        fixture.detectChanges();
        expect(host().querySelectorAll('[data-date]')).toHaveLength(CALENDAR_DAYS_COUNT);
    });

    it('keeps keyboard focus on a selectable day when the next day is read-only', () => {
        fixture.componentRef.setInput('appearance', 'month-grid');
        fixture.componentRef.setInput('latestSelectableDate', MARCH_DATE);
        component.value.set(MARCH_DATE);
        fixture.detectChanges();
        const day = requireElement('[data-date="2025-03-15"]');
        day.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
        fixture.detectChanges();
        expect(day.getAttribute('tabindex')).toBe('0');
        expect(host().querySelectorAll('button[data-date][tabindex="0"]:not([disabled])')).toHaveLength(1);
    });
}

function registerCalendarFallbackTests(): void {
    describe('fallback month, language and year range', () => {
        it('starts in the current month and follows an external date when no month was supplied', () => {
            const additional = TestBed.createComponent(FdUiCalendarComponent);
            additional.detectChanges();
            const current = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(new Date());
            const rendered = additional.nativeElement as HTMLElement;
            expect(rendered.querySelector('.fd-ui-calendar__title')?.textContent.trim()).toBe(current);

            additional.componentRef.setInput('value', MARCH_DATE);
            additional.detectChanges();
            expect(rendered.querySelector('.fd-ui-calendar__title')?.textContent.trim()).toBe('March 2025');
            expect(rendered.querySelector('[aria-selected="true"]')?.getAttribute('data-date')).toBe('2025-03-15');
        });

        it('recomputes localized labels when the language changes without shifting the active day', () => {
            component.value.set(MARCH_DATE);
            fixture.detectChanges();
            const slots = [...host().querySelectorAll('.fd-ui-calendar__weekday')];
            const translate = TestBed.inject(TranslateService);
            translate.setTranslation('de', {});
            translate.use('de');
            fixture.detectChanges();

            expect(requireElement('.fd-ui-calendar__title').textContent.trim()).toBe('März 2025');
            expect(weekdayLabels()[0]).toBe('Mo');
            expect(requireElement('[tabindex="0"][role="gridcell"]').getAttribute('data-date')).toBe('2025-03-15');
            for (const [index, slot] of host().querySelectorAll('.fd-ui-calendar__weekday').entries()) {
                expect(slot).toBe(slots[index]);
            }
        });

        it('includes an externally displayed year beyond the default range when no maximum is set', () => {
            const scrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
            Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
            onTestFinished(() => {
                if (scrollIntoView === undefined) {
                    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
                } else {
                    Object.defineProperty(Element.prototype, 'scrollIntoView', scrollIntoView);
                }
            });
            const farFuture = new Date('2190-03-01T00:00:00');
            fixture.componentRef.setInput('allowYearSelection', true);
            fixture.componentRef.setInput('min', new Date('2189-01-01T00:00:00'));
            fixture.componentRef.setInput('displayMonth', farFuture);
            fixture.detectChanges();
            const year = requireElement('fd-ui-select button');
            expect(year.textContent).toContain('2190');

            year.click();
            fixture.detectChanges();
            const options = [...document.querySelectorAll<HTMLButtonElement>('button[role="option"]')];
            expect(options.map(option => option.textContent.trim())).toEqual(['2189', '2190']);
            requiredItem(options, 0).click();
            fixture.detectChanges();
            expect(component.displayMonth()).toEqual(new Date('2189-03-01T00:00:00'));
        });
    });
}

function registerKeyboardContractTests(): void {
    describe('native calendar keyboard behavior', () => {
        it.each([
            ['ArrowUp', '2025-03-08'],
            ['ArrowDown', '2025-03-22'],
            ['Home', '2025-03-10'],
            ['End', '2025-03-16'],
            ['PageUp', '2025-02-15'],
        ])('moves the active date with %s and does not change selection until activation', (key, date) => {
            const dateSelected = vi.fn<(selected: Date) => void>();
            component.dateSelected.subscribe(dateSelected);
            component.value.set(MARCH_DATE);
            fixture.detectChanges();
            const original = requireElement('[data-date="2025-03-15"]');
            original.focus();
            const move = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            original.dispatchEvent(move);
            fixture.detectChanges();

            const target = requireElement(`[data-date="${date}"]`);
            expect(move.defaultPrevented).toBe(true);
            expect(target.getAttribute('tabindex')).toBe('0');
            expect(document.activeElement).toBe(target);
            expect(component.value()).toEqual(MARCH_DATE);
            expect(dateSelected).not.toHaveBeenCalled();
            target.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
            fixture.detectChanges();
            expect(target.getAttribute('aria-selected')).toBe('true');
            expect(component.value()).toEqual(new Date(`${date}T00:00:00`));
            expect(dateSelected).toHaveBeenCalledExactlyOnceWith(new Date(`${date}T00:00:00`));
        });

        it('lets Tab propagate and keeps the selected day when leaving the grid', () => {
            component.value.set(MARCH_DATE);
            fixture.detectChanges();
            const original = requireElement('[data-date="2025-03-15"]');
            const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
            original.dispatchEvent(tab);
            fixture.detectChanges();

            expect(tab.defaultPrevented).toBe(false);
            expect(original.getAttribute('aria-selected')).toBe('true');
            expect(component.value()).toEqual(MARCH_DATE);
        });

        it('does not disturb outside focus when the parent replaces the displayed month before queued focus renders', () => {
            component.value.set(MARCH_DATE);
            fixture.detectChanges();
            const original = requireElement('[data-date="2025-03-15"]');
            const outside = document.createElement('button');
            host().before(outside);
            onTestFinished(() => {
                outside.remove();
            });

            original.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
            fixture.componentRef.setInput('displayMonth', new Date('2025-08-01T00:00:00'));
            outside.focus();
            fixture.detectChanges();

            expect(host().querySelector('[data-date="2025-03-16"]')).toBeNull();
            expect(requireElement('.fd-ui-calendar__title').textContent.trim()).toBe('August 2025');
            expect(document.activeElement).toBe(outside);
        });
    });
}

function weekdayLabels(): Array<string | null> {
    return Array.from(host().querySelectorAll('.fd-ui-calendar__weekday')).map(label => label.textContent.trim());
}

function registerWeekSelectionTests(): void {
    describe('week selection', () => {
        it('keeps a keyboard target in the displayed month after moving away from the selected date', () => {
            component.value.set(MARCH_DATE);
            fixture.detectChanges();
            component['showNextMonth']();
            fixture.detectChanges();
            expect(component['activeDate']().getMonth()).toBe(APRIL_INDEX);
            expect(host().querySelectorAll('button[data-date][tabindex="0"]')).toHaveLength(1);
        });
        it('normalizes the selected value to Monday and highlights the whole week', () => {
            const dateSelected = vi.fn<(selected: Date) => void>();
            component.dateSelected.subscribe(dateSelected);
            fixture.componentRef.setInput('selectionMode', 'week');
            fixture.detectChanges();

            requireElement('[data-date="2025-03-15"]').click();
            fixture.detectChanges();

            expect(component.value()?.getDate()).toBe(MIN_DAY);
            expect(dateSelected).toHaveBeenCalledExactlyOnceWith(new Date(TEST_YEAR, MARCH_INDEX, MIN_DAY));
            expect(host().querySelectorAll('.fd-ui-calendar__day--week-selected')).toHaveLength(WEEK_DAYS_COUNT);
        });

        it('keeps standalone appearance by default and supports embedded appearance', () => {
            expect(requireElement('.fd-ui-calendar').classList).not.toContain('fd-ui-calendar--embedded');

            fixture.componentRef.setInput('appearance', 'embedded');
            fixture.detectChanges();

            expect(requireElement('.fd-ui-calendar').classList).toContain('fd-ui-calendar--embedded');
        });
    });
}

function registerRenderTests(): void {
    describe('rendering', () => {
        it('should render six calendar weeks', () => {
            const rows = host().querySelectorAll('.fd-ui-calendar__week');
            const cells = host().querySelectorAll('.fd-ui-calendar__day');

            expect(rows).toHaveLength(CALENDAR_WEEKS_COUNT);
            expect(cells).toHaveLength(CALENDAR_DAYS_COUNT);
        });

        it('should render weekday labels starting on Monday by default', () => {
            const labels = weekdayLabels();

            expect(labels[0]).toBe('Mon');
            expect(labels[CALENDAR_WEEKS_COUNT]).toBe('Sun');
        });

        it('should render weekday labels starting on Sunday when configured', () => {
            fixture.componentRef.setInput('weekStartsOn', 0);
            fixture.detectChanges();

            const labels = weekdayLabels();

            expect(labels[0]).toBe('Sun');
            expect(labels[CALENDAR_WEEKS_COUNT]).toBe('Sat');
        });

        it('should render translated month navigation labels', () => {
            const controls = Array.from(host().querySelectorAll<HTMLButtonElement>('.fd-ui-calendar__header button'));

            expect(requiredItem(controls, 0).getAttribute('aria-label')).toBe('CALENDAR.PREVIOUS_MONTH');
            expect(requiredItem(controls, 1).getAttribute('aria-label')).toBe('CALENDAR.NEXT_MONTH');
        });

        it('should render date markers and include their labels in the accessible date name', () => {
            fixture.componentRef.setInput('markers', [
                { date: '2025-03-15', tone: 'danger', label: 'Logged bleeding' },
                { date: '2025-03-15', tone: 'danger', label: 'Logged bleeding' },
                { date: '2025-03-15', tone: 'warning', label: 'Predicted period' },
            ]);
            fixture.detectChanges();

            const markedDate = requireElement('[data-date="2025-03-15"]');
            expect(markedDate.querySelectorAll('.fd-ui-calendar__marker')).toHaveLength(2);
            expect(markedDate.getAttribute('aria-label')).toContain('Logged bleeding');
            expect(markedDate.getAttribute('aria-label')).toContain('Predicted period');
            expect(markedDate.getAttribute('aria-label')?.match(/Logged bleeding/g)).toHaveLength(1);
        });
    });
}

function registerSelectionTests(): void {
    describe('selection', () => {
        it('should select enabled date and mark it selected', () => {
            const modelChanged = vi.fn();
            const dateSelected = vi.fn();
            component.value.subscribe(modelChanged);
            component.dateSelected.subscribe(dateSelected);
            const selected = requireElement('[data-date="2025-03-15"]');
            selected.click();
            fixture.detectChanges();

            expect(component.value()?.getFullYear()).toBe(TEST_YEAR);
            expect(component.value()?.getMonth()).toBe(MARCH_INDEX);
            expect(component.value()?.getDate()).toBe(TEST_DAY);

            expect(selected.classList).toContain('fd-ui-calendar__day--selected');
            expect(selected.getAttribute('aria-selected')).toBe('true');
            expect(dateSelected).toHaveBeenCalledExactlyOnceWith(MARCH_DATE);
            expect(modelChanged).toHaveBeenCalledBefore(dateSelected);
        });

        it('rejects a click after the minimum moves past a day but before its disabled state renders', () => {
            const selected = vi.fn();
            component.dateSelected.subscribe(selected);
            const day = requireElement('[data-date="2025-03-09"]');
            expect(day.matches(':disabled')).toBe(false);
            fixture.componentRef.setInput('min', new Date(TEST_YEAR, MARCH_INDEX, MIN_DAY));
            day.click();
            fixture.detectChanges();

            expect(requireElement('[data-date="2025-03-09"]').matches(':disabled')).toBe(true);
            expect(component.value()).toBeNull();
            expect(selected).not.toHaveBeenCalled();
        });

        it('should disable dates outside configured range', () => {
            const dateSelected = vi.fn<(selected: Date) => void>();
            component.dateSelected.subscribe(dateSelected);
            fixture.componentRef.setInput('min', new Date(TEST_YEAR, MARCH_INDEX, MIN_DAY));
            fixture.componentRef.setInput('max', new Date(TEST_YEAR, MARCH_INDEX, MAX_DAY));
            fixture.detectChanges();

            const beforeMin = requireElement('[data-date="2025-03-09"]') as HTMLButtonElement;
            const inRange = requireElement('[data-date="2025-03-15"]') as HTMLButtonElement;
            const afterMax = requireElement('[data-date="2025-03-21"]') as HTMLButtonElement;

            expect(beforeMin.disabled).toBe(true);
            expect(inRange.disabled).toBe(false);
            expect(afterMax.disabled).toBe(true);
            beforeMin.click();
            afterMax.click();
            expect(dateSelected).not.toHaveBeenCalled();
        });
    });
}

function registerNavigationTests(): void {
    describe('navigation', () => {
        it('selects the latest arrow target when Enter arrives before focus renders', () => {
            component.value.set(MARCH_DATE);
            fixture.detectChanges();
            const original = requireElement('[data-date="2025-03-15"]');
            original.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
            original.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
            original.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            expect(component.value()).toEqual(new Date(TEST_YEAR, MARCH_INDEX, TEST_DAY - 2));
        });

        it('selects the next month target before its new cells render', () => {
            component.value.set(MARCH_DATE);
            fixture.detectChanges();
            const original = requireElement('[data-date="2025-03-15"]');
            original.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));
            original.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            expect(component.value()).toEqual(new Date(TEST_YEAR, APRIL_INDEX, TEST_DAY));
        });

        it('continues navigation from the selected target while focus is pending', async () => {
            component.value.set(MARCH_DATE);
            fixture.detectChanges();
            const original = requireElement('[data-date="2025-03-15"]');
            for (const key of ['ArrowLeft', 'Enter', 'ArrowRight', 'Enter']) {
                original.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
            }
            expect(component.value()).toEqual(MARCH_DATE);
            fixture.detectChanges();
            await waitForAsyncTasksAsync();
            expect(document.activeElement?.getAttribute('data-date')).toBe('2025-03-15');
        });

        it('should move display month with header controls', () => {
            component['showNextMonth']();
            expect(component.displayMonth()?.getMonth()).toBe(APRIL_INDEX);

            component['showPreviousMonth']();
            expect(component.displayMonth()?.getMonth()).toBe(MARCH_INDEX);
        });

        it('should select date from enter key', () => {
            const event = new KeyboardEvent('keydown', { key: 'Enter' });
            const preventDefaultSpy = vi.spyOn(event, 'preventDefault');

            component['onCellKeydown'](event, MARCH_DATE);

            expect(preventDefaultSpy).toHaveBeenCalled();
            expect(component.value()?.getDate()).toBe(TEST_DAY);
        });

        it('should navigate with keyboard and clamp to min date', async () => {
            fixture.componentRef.setInput('min', new Date(TEST_YEAR, MARCH_INDEX, MIN_DAY));
            fixture.detectChanges();
            const event = new KeyboardEvent('keydown', { key: 'ArrowLeft' });
            const preventDefaultSpy = vi.spyOn(event, 'preventDefault');

            component['onCellKeydown'](event, new Date(TEST_YEAR, MARCH_INDEX, MIN_DAY));
            fixture.detectChanges();
            await waitForAsyncTasksAsync();

            expect(preventDefaultSpy).toHaveBeenCalled();
            const active = requireElement('[data-date="2025-03-10"]');
            expect(active.classList).toContain('fd-ui-calendar__day--active');
        });

        it('should change visible month when keyboard navigation leaves current month', () => {
            const event = new KeyboardEvent('keydown', { key: 'PageDown' });

            component['onCellKeydown'](event, MARCH_DATE);

            expect(component.displayMonth()?.getMonth()).toBe(APRIL_INDEX);
        });
    });
}

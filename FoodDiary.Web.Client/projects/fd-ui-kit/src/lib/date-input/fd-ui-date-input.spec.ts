import { afterEveryRender, Component, Directive, inject } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../src/testing/translate-testing.module';
import { FdUiDateInputComponent } from './fd-ui-date-input';

const TEST_YEAR = 2025;
const MARCH_INDEX = 2;
const JUNE_INDEX = 5;
const TEST_DAY = 15;
const JUNE_DAY = 20;
const MARCH_DATE_STRING = '2025-03-15';
const JANUARY_DATE_STRING = '2025-01-01';

@Directive({ selector: '[fdUiResetOnAttach]' })
class ResetOnAttachDirective {
    public constructor() {
        inject(FdUiDateInputComponent).reset();
    }
}

@Component({
    imports: [FdUiDateInputComponent, ResetOnAttachDirective],
    template: '<fd-ui-date-input fdUiResetOnAttach [allowManualInput]="true" value="2025-03-15" />',
})
class EarlyResetHost {}

let component: FdUiDateInputComponent;
let fixture: ComponentFixture<FdUiDateInputComponent>;

const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
const requireElement = (selector: string): HTMLElement => {
    const element = host().querySelector<HTMLElement>(selector);
    if (element === null) {
        throw new Error(`Expected element ${selector} to exist.`);
    }

    return element;
};

const requireButtonElement = (selector: string): HTMLButtonElement => {
    const element = host().querySelector<HTMLButtonElement>(selector);
    if (element === null) {
        throw new Error(`Expected button ${selector} to exist.`);
    }

    return element;
};

const requireInputElement = (selector: string): HTMLInputElement => {
    const element = host().querySelector<HTMLInputElement>(selector);
    if (element === null) {
        throw new Error(`Expected input ${selector} to exist.`);
    }

    return element;
};

describe('FdUiDateInputComponent', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [FdUiDateInputComponent],
            providers: [provideTranslateTesting()],
        }).compileComponents();

        fixture = TestBed.createComponent(FdUiDateInputComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('keeps accessible required semantics when the asterisk is hidden', () => {
        fixture.componentRef.setInput('label', 'Date');
        fixture.componentRef.setInput('required', true);
        fixture.componentRef.setInput('showRequiredIndicator', false);
        fixture.detectChanges();
        expect(requireInputElement('input').getAttribute('aria-required')).toBe('true');
        expect(host().querySelector('.fd-ui-date-input__required')).toBeNull();
    });

    it('accepts a distant birthday through native keyboard input and rejects dates outside bounds', () => {
        fixture.componentRef.setInput('allowManualInput', true);
        fixture.componentRef.setInput('max', '2026-09-30');
        fixture.detectChanges();
        const input = requireInputElement('input');
        expect(input.type).toBe('date');
        expect(input.readOnly).toBe(false);
        expect(input.getAttribute('role')).toBeNull();
        expect(input.getAttribute('aria-expanded')).toBeNull();
        expect(input.getAttribute('aria-haspopup')).toBeNull();
        const picker = requireButtonElement('.fd-ui-date-input__suffix');
        expect(picker.getAttribute('aria-haspopup')).toBe('dialog');
        expect(picker.getAttribute('aria-expanded')).toBe('false');
        picker.click();
        fixture.detectChanges();
        expect(picker.getAttribute('aria-expanded')).toBe('true');
        input.value = '1995-06-15';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(component.value()).toBe('1995-06-15');
        input.value = '2027-01-01';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(component.value()).toBe('1995-06-15');
        expect(component.touched()).toBe(true);
    });

    it('clears an optional date once and returns focus to the field', () => {
        fixture.componentRef.setInput('value', MARCH_DATE_STRING);
        fixture.componentRef.setInput('clearAriaLabel', 'Clear date');
        fixture.detectChanges();
        const changed = vi.fn();
        const touched = vi.fn();
        component.value.subscribe(changed);
        component.touch.subscribe(touched);
        const clear = requireButtonElement('[aria-label="Clear date"]');
        clear.focus();
        expect(document.activeElement).toBe(clear);
        clear.click();
        fixture.detectChanges();
        expect(component.value()).toBeNull();
        expect(component.touched()).toBe(true);
        expect(changed).toHaveBeenCalledExactlyOnceWith(null);
        expect(touched).toHaveBeenCalledOnce();
        expect(requireInputElement('input').value).toBe('');
        expect(host().querySelector('[aria-label="Clear date"]')).toBeNull();
        expect(document.activeElement).toBe(requireInputElement('input'));
    });

    registerLabelTests();
    registerLocalizedInputTests();
    registerManualInputValidationTests();
    registerValueAccessorTests();
    registerStateTests();
    registerLocalDayTests();
    registerCalendarFocusTests();
    registerCalendarTriggerFocusTests();
    registerInteractionTests();
    registerRenderedInputTests();
    registerAttachmentTests();
});

function registerAttachmentTests(): void {
    describe('date control attachment and focus handoff', () => {
        it('can reset during parent directive creation before the native input is attached', () => {
            const parent = TestBed.createComponent(EarlyResetHost);
            parent.detectChanges();

            const rendered = parent.nativeElement as HTMLElement;
            expect(rendered.querySelector('input')?.value).toBe(MARCH_DATE_STRING);
            expect(rendered.querySelector('input')?.getAttribute('aria-invalid')).toBeNull();
        });

        it('marks the date field touched only after focus leaves its input and calendar button', () => {
            const input = requireInputElement('input');
            const picker = requireButtonElement('button[aria-haspopup="dialog"]');
            const touch = vi.fn();
            component.touch.subscribe(touch);
            input.focus();
            picker.focus();
            fixture.detectChanges();
            expect(document.activeElement).toBe(picker);
            expect(component.touched()).toBe(false);
            expect(touch).not.toHaveBeenCalled();

            picker.blur();
            fixture.detectChanges();
            expect(component.touched()).toBe(true);
            expect(touch).toHaveBeenCalledOnce();
        });

        it('keeps focus on the opener when the backdrop dismisses the newly attached calendar', async () => {
            const input = requireInputElement('input');
            input.focus();
            const dismissed = vi.fn();
            const dismissFirstRender = TestBed.runInInjectionContext(() =>
                afterEveryRender({
                    write: () => {
                        const backdrop = document.querySelector<HTMLElement>('.cdk-overlay-backdrop');
                        if (backdrop !== null && document.getElementById(`${component.id()}-dialog`) !== null) {
                            backdrop.click();
                            dismissed();
                        }
                    },
                }),
            );
            onTestFinished(() => {
                dismissFirstRender.destroy();
            });

            input.click();
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();

            expect(dismissed).toHaveBeenCalled();
            expect(document.getElementById(`${component.id()}-dialog`)).toBeNull();
            expect(document.activeElement).toBe(input);
            expect(component.value()).toBeNull();
        });
    });
}

function registerRenderedInputTests(): void {
    describe('rendered input boundaries', () => {
        it('leaves text editing keys with a manual input and opens its calendar with ArrowDown', () => {
            const input = prepareManualDateInput();
            const keys = [
                new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, cancelable: true }),
                new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }),
                new KeyboardEvent('keydown', { key: ' ', cancelable: true }),
            ];
            for (const key of keys) {
                input.dispatchEvent(key);
                expect(key.defaultPrevented).toBe(false);
            }
            fixture.detectChanges();
            expect(document.getElementById(`${component.id()}-dialog`)).toBeNull();

            const down = new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true });
            input.dispatchEvent(down);
            fixture.detectChanges();
            expect(down.defaultPrevented).toBe(true);
            expect(document.getElementById(`${component.id()}-dialog`)).not.toBeNull();
        });

        it('enforces the earliest date for localized text, even when native validity allows it', () => {
            fixture.componentRef.setInput('allowManualInput', true);
            fixture.componentRef.setInput('manualInputFormat', 'localized');
            fixture.componentRef.setInput('earliestDate', '2025-03-10');
            fixture.componentRef.setInput('invalidDateLabel', 'Invalid date');
            fixture.componentRef.setInput('value', MARCH_DATE_STRING);
            fixture.detectChanges();
            const input = requireInputElement('input');
            const changed = vi.fn();
            component.value.subscribe(changed);

            input.value = '03/09/2025';
            expect(input.validity.valid).toBe(true);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            fixture.detectChanges();
            expect(input.getAttribute('aria-invalid')).toBe('true');
            expect(component.value()).toBe(MARCH_DATE_STRING);
            expect(changed).not.toHaveBeenCalled();

            input.value = '03/10/2025';
            input.dispatchEvent(new Event('input', { bubbles: true }));
            fixture.detectChanges();
            expect(input.getAttribute('aria-invalid')).toBeNull();
            expect(changed).toHaveBeenCalledExactlyOnceWith('2025-03-10');
        });

        it('blocks clear and open immediately when disabled, before the buttons repaint', () => {
            fixture.componentRef.setInput('clearAriaLabel', 'Clear date');
            fixture.componentRef.setInput('value', MARCH_DATE_STRING);
            fixture.detectChanges();
            const clear = requireButtonElement('button[aria-label="Clear date"]');
            const calendar = requireButtonElement('button[aria-haspopup="dialog"]');
            expect(clear.disabled).toBe(false);

            fixture.componentRef.setInput('disabled', true);
            clear.click();
            calendar.click();
            fixture.detectChanges();

            expect(component.value()).toBe(MARCH_DATE_STRING);
            expect(component.touched()).toBe(false);
            expect(document.getElementById(`${component.id()}-dialog`)).toBeNull();
            expect(clear.disabled).toBe(true);
            expect(calendar.disabled).toBe(true);
        });
    });
}

function registerLocalizedInputTests(): void {
    describe('localized manual entry', () => {
        it('uses one calendar button, validates Russian input and preserves the previous date on an invalid draft', () => {
            fixture.componentRef.setInput('allowManualInput', true);
            fixture.componentRef.setInput('manualInputFormat', 'localized');
            fixture.componentRef.setInput('max', '2026-09-30');
            TestBed.inject(TranslateService).use('ru').subscribe();
            fixture.detectChanges();
            const input = requireInputElement('input');
            expect(input.type).toBe('text');
            expect(input.placeholder).toBe('DD.MM.YYYY');
            expect(host().querySelectorAll('button[aria-haspopup="dialog"]')).toHaveLength(1);
            input.value = '15.06.1995';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();
            expect(component.value()).toBe('1995-06-15');
            input.value = '31.02.1995';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();
            expect(component.value()).toBe('1995-06-15');
            expect(input.value).toBe('31.02.1995');
            expect(input.getAttribute('aria-invalid')).toBe('true');
            input.value = '16.06.1995';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();
            expect(component.value()).toBe('1995-06-16');
            input.value = '';
            input.dispatchEvent(new Event('input'));
            expect(component.value()).toBeNull();
        });

        it('reformats the same calendar day when the application language changes', () => {
            fixture.componentRef.setInput('allowManualInput', true);
            fixture.componentRef.setInput('manualInputFormat', 'localized');
            fixture.componentRef.setInput('value', '1995-06-15');
            TestBed.inject(TranslateService).use('ru').subscribe();
            fixture.detectChanges();
            expect(requireInputElement('input').value).toBe('15.06.1995');
            TestBed.inject(TranslateService).use('en').subscribe();
            fixture.detectChanges();
            expect(requireInputElement('input').value).toBe('06/15/1995');
            expect(component.value()).toBe('1995-06-15');
        });
    });
}

function registerManualInputValidationTests(): void {
    describe('manual input validation state', () => {
        it('waits until leaving a partial date before showing its specific validation message', () => {
            const input = prepareManualDateInput();
            fixture.componentRef.setInput('manualInputFormat', 'localized');
            fixture.componentRef.setInput('errors', [{ kind: 'birthDateInput' }]);
            fixture.detectChanges();
            input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
            input.value = '1';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();

            expect(host().querySelector('[role="alert"]'), 'Do not interrupt an unfinished date').toBeNull();
            expect(input.getAttribute('aria-invalid')).toBeNull();
            expect(component.value()).toBe(MARCH_DATE_STRING);

            input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
            fixture.detectChanges();
            expect(host().querySelector('[role="alert"]')?.textContent).toBe('Invalid date');
            expect(input.getAttribute('aria-describedby')).toBe(host().querySelector('[role="alert"]')?.id);
        });

        it('prefers the supplied date message over an unknown framework validation kind', () => {
            const input = prepareManualDateInput();
            fixture.componentRef.setInput('errors', [{ kind: 'birthDateInput' }]);
            fixture.detectChanges();
            input.value = '2027-01-01';
            input.dispatchEvent(new Event('input'));
            input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
            fixture.detectChanges();

            expect(host().querySelector('[role="alert"]')?.textContent).toBe('Invalid date');
        });

        it('reports invalid input without emitting a replacement value, then recovers', () => {
            const input = prepareManualDateInput();
            const invalid = vi.fn();
            const changed = vi.fn();
            component.manualInputInvalidChange.subscribe(invalid);
            component.value.subscribe(changed);

            input.value = '2027-01-01';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();

            expect(invalid).toHaveBeenLastCalledWith(true);
            expect(changed).not.toHaveBeenCalled();
            expect(component.value()).toBe(MARCH_DATE_STRING);
            expect(input.value).toBe('2027-01-01');

            input.value = MARCH_DATE_STRING;
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();
            expect(invalid).toHaveBeenLastCalledWith(false);
        });

        it.each([MARCH_DATE_STRING, null])('resets an invalid DOM draft back to the unchanged model value %s', modelValue => {
            const input = prepareManualDateInput();
            fixture.componentRef.setInput('value', modelValue);
            fixture.detectChanges();
            input.value = '2027-01-01';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();
            const invalid = vi.fn();
            component.manualInputInvalidChange.subscribe(invalid);

            component.reset();
            fixture.detectChanges();

            expect(input.value).toBe(modelValue ?? '');
            expect(input.getAttribute('aria-invalid')).toBeNull();
            expect(invalid).toHaveBeenLastCalledWith(false);
            expect(component.touched()).toBe(false);
        });

        it('clears an invalid optional draft intentionally', () => {
            const input = prepareManualDateInput();
            input.value = '2027-01-01';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();

            input.value = '';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();

            expect(component.value()).toBeNull();
            expect(input.getAttribute('aria-invalid')).toBeNull();
        });
    });
}

function prepareManualDateInput(): HTMLInputElement {
    fixture.componentRef.setInput('allowManualInput', true);
    fixture.componentRef.setInput('max', '2026-09-30');
    fixture.componentRef.setInput('value', MARCH_DATE_STRING);
    fixture.componentRef.setInput('invalidDateLabel', 'Invalid date');
    fixture.detectChanges();
    return requireInputElement('input');
}

function registerLabelTests(): void {
    describe('label', () => {
        it('should render label', () => {
            fixture.componentRef.setInput('label', 'Date of Birth');
            fixture.detectChanges();

            const label = requireElement('.fd-ui-date-input__label-text');
            expect(label.textContent).toContain('Date of Birth');
        });

        it('should not render label when not provided', () => {
            const label = host().querySelector('.fd-ui-date-input__label');
            expect(label).toBeNull();
        });

        it('should use the field label as the calendar button accessible name', () => {
            fixture.componentRef.setInput('label', 'Filter from');
            fixture.detectChanges();

            expect(requireButtonElement('.fd-ui-date-input__suffix').getAttribute('aria-label')).toBe('Filter from');
        });

        it('should expose the popup input as a combobox', () => {
            expect(requireInputElement('.fd-ui-date-input__control').getAttribute('role')).toBe('combobox');
        });

        it('should support a dedicated calendar button accessible name', () => {
            fixture.componentRef.setInput('label', 'Date');
            fixture.componentRef.setInput('pickerAriaLabel', 'Open start date calendar');
            fixture.detectChanges();

            expect(requireButtonElement('.fd-ui-date-input__suffix').getAttribute('aria-label')).toBe('Open start date calendar');
        });

        it('should show required asterisk', () => {
            fixture.componentRef.setInput('label', 'Date');
            fixture.componentRef.setInput('required', true);
            fixture.detectChanges();

            const asterisk = requireElement('.fd-ui-date-input__required');
            expect(asterisk.textContent).toContain('*');
        });

        it('should not show required asterisk when not required', () => {
            fixture.componentRef.setInput('label', 'Date');
            fixture.componentRef.setInput('required', false);
            fixture.detectChanges();

            const asterisk = host().querySelector('.fd-ui-date-input__required');
            expect(asterisk).toBeNull();
        });
    });
}

function registerValueAccessorTests(): void {
    describe('signal form control', () => {
        it('should write value from model with string', () => {
            component.value.set(MARCH_DATE_STRING);
            fixture.detectChanges();

            const dateValue = component['internalValue']();
            expect(dateValue).toBeTruthy();
            expect(dateValue?.getFullYear()).toBe(TEST_YEAR);
            expect(dateValue?.getMonth()).toBe(MARCH_INDEX);
            expect(dateValue?.getDate()).toBe(TEST_DAY);
        });

        it('should write null value', () => {
            component.value.set(JANUARY_DATE_STRING);
            fixture.detectChanges();
            expect(component['internalValue']()).toBeTruthy();

            component.value.set(null);
            fixture.detectChanges();
            expect(component['internalValue']()).toBeNull();
        });

        it('should write Date object from model', () => {
            const date = new Date(TEST_YEAR, JUNE_INDEX, JUNE_DAY);
            component.value.set(date);
            fixture.detectChanges();

            const dateValue = component['internalValue']();
            expect(dateValue).toBeTruthy();
            expect(dateValue?.getFullYear()).toBe(TEST_YEAR);
            expect(dateValue?.getMonth()).toBe(JUNE_INDEX);
            expect(dateValue?.getDate()).toBe(JUNE_DAY);
        });
    });
}

function registerStateTests(): void {
    describe('state', () => {
        it('should display error', () => {
            fixture.componentRef.setInput('error', 'Date is required');
            fixture.detectChanges();

            const errorEl = requireElement('.fd-ui-date-input__error');
            expect(errorEl.textContent).toContain('Date is required');
        });

        it('should not display error when null', () => {
            fixture.componentRef.setInput('error', null);
            fixture.detectChanges();

            const errorEl = host().querySelector('.fd-ui-date-input__error');
            expect(errorEl).toBeNull();
        });

        it('should not apply error class when error is omitted', () => {
            const container = requireElement('.fd-ui-date-input');
            expect(container.classList).not.toContain('fd-ui-date-input--has-error');
        });

        it('should not apply error class when error is empty', () => {
            fixture.componentRef.setInput('error', '');
            fixture.detectChanges();

            const container = requireElement('.fd-ui-date-input');
            expect(container.classList).not.toContain('fd-ui-date-input--has-error');
        });

        it('should apply error class when error is provided', () => {
            fixture.componentRef.setInput('error', 'Date is required');
            fixture.detectChanges();

            const container = requireElement('.fd-ui-date-input');
            expect(container.classList).toContain('fd-ui-date-input--has-error');
        });

        it('should apply size class', () => {
            fixture.componentRef.setInput('size', 'lg');
            fixture.detectChanges();

            const container = requireElement('.fd-ui-date-input');
            expect(container.classList).toContain('fd-ui-date-input--size-lg');
        });

        it('should default to md size class', () => {
            const container = requireElement('.fd-ui-date-input');
            expect(container.classList).toContain('fd-ui-date-input--size-md');
        });

        it('disables and re-enables the field and picker together', () => {
            fixture.componentRef.setInput('disabled', true);
            fixture.detectChanges();

            expect(requireInputElement('input').disabled).toBe(true);

            const suffixButton = requireButtonElement('.fd-ui-date-input__suffix');
            expect(suffixButton.disabled).toBe(true);

            fixture.componentRef.setInput('disabled', false);
            fixture.detectChanges();

            expect(requireInputElement('input').disabled).toBe(false);
            expect(requireButtonElement('.fd-ui-date-input__suffix').disabled).toBe(false);
        });

        it('should update value with formatted date string when date is selected', () => {
            component['onDateSelect'](new Date(TEST_YEAR, MARCH_INDEX, TEST_DAY));

            expect(component.value()).toBe(MARCH_DATE_STRING);
        });
    });
}

function registerLocalDayTests(): void {
    describe('local day changes', () => {
        const resumeOnDay = (day: number): void => {
            vi.setSystemTime(new Date(TEST_YEAR, MARCH_INDEX, day));
            document.dispatchEvent(new Event('visibilitychange'));
            fixture.detectChanges();
        };

        beforeEach(() => {
            vi.useFakeTimers({ toFake: ['Date'] });
            onTestFinished(() => {
                vi.useRealTimers();
            });
            resumeOnDay(TEST_DAY - 1);
        });

        it.each([
            { language: 'en', formatted: '03/15/2025' },
            { language: 'ru', formatted: '15.03.2025' },
        ])('displays the selected date in $language and reserves the today label for the current day', ({ language, formatted }) => {
            TestBed.inject(TranslateService).use(language).subscribe();
            fixture.componentRef.setInput('value', MARCH_DATE_STRING);
            fixture.detectChanges();
            const control = requireInputElement('.fd-ui-date-input__control');
            expect(control.value).toBe(formatted);

            fixture.componentRef.setInput('todayLabel', 'Today');
            fixture.detectChanges();
            expect(control.value).toBe(formatted);

            resumeOnDay(TEST_DAY);
            expect(control.value).toBe('Today');

            resumeOnDay(TEST_DAY + 1);
            expect(control.value).toBe(formatted);
            expect(component.value()).toBe(MARCH_DATE_STRING);
        });

        it('keeps a manually browsed month when an empty picker stays open overnight', () => {
            component['openDatePicker']();
            const selectedMonth = new Date(TEST_YEAR, JUNE_INDEX, JUNE_DAY);
            component['onDisplayMonthChange'](selectedMonth);

            resumeOnDay(TEST_DAY);

            expect(component['displayMonth']()).toBe(selectedMonth);
            expect(component.value()).toBeNull();
        });

        it('switches from today to a localized yesterday and then the calendar date without modifying the model', () => {
            TestBed.inject(TranslateService).use('ru').subscribe();
            fixture.componentRef.setInput('value', MARCH_DATE_STRING);
            fixture.componentRef.setInput('todayLabel', 'Сегодня');
            fixture.componentRef.setInput('yesterdayLabel', 'Вчера');
            const control = requireInputElement('input');

            resumeOnDay(TEST_DAY);
            expect(control.value).toBe('Сегодня');
            resumeOnDay(TEST_DAY + 1);
            expect(control.value).toBe('Вчера');
            fixture.componentRef.setInput('yesterdayLabel', 'Yesterday');
            fixture.detectChanges();
            expect(control.value).toBe('Yesterday');
            resumeOnDay(TEST_DAY + 2);
            expect(control.value).toBe('15.03.2025');
            expect(component.value()).toBe(MARCH_DATE_STRING);
        });

        it('supports yesterday independently across a year boundary and keeps manual input editable', () => {
            vi.setSystemTime(new Date(TEST_YEAR, 0, 1));
            document.dispatchEvent(new Event('visibilitychange'));
            fixture.componentRef.setInput('value', '2024-12-31');
            fixture.componentRef.setInput('yesterdayLabel', 'Yesterday');
            fixture.detectChanges();
            const control = requireInputElement('input');
            expect(control.value).toBe('Yesterday');

            fixture.componentRef.setInput('allowManualInput', true);
            fixture.detectChanges();
            expect(control.value).toBe('2024-12-31');
        });
    });
}

function registerCalendarFocusTests(): void {
    describe('calendar focus', () => {
        it.each([
            { label: 'From', picker: undefined, expected: 'From' },
            { label: 'From', picker: 'Choose start date', expected: 'Choose start date' },
            { label: undefined, picker: undefined, expected: 'Choose date' },
        ])('exposes the announced dialog with its accessible name $expected', ({ label, picker, expected }) => {
            const translate = TestBed.inject(TranslateService);
            translate.setTranslation('en', { CALENDAR: { CHOOSE_DATE: 'Choose date' } });
            translate.use('en').subscribe();
            fixture.componentRef.setInput('label', label);
            fixture.componentRef.setInput('pickerAriaLabel', picker);
            component['openDatePicker']();
            fixture.detectChanges();
            const panel = document.getElementById(`${component.id()}-dialog`);
            expect(panel?.getAttribute('role')).toBe('dialog');
            expect(panel?.getAttribute('aria-modal')).toBe('true');
            expect(panel?.getAttribute('aria-label')).toBe(expected);
        });

        it('moves keyboard focus into the selected date when opening the calendar', async () => {
            fixture.componentRef.setInput('value', MARCH_DATE_STRING);
            fixture.detectChanges();
            requireInputElement('input').focus();
            requireInputElement('input').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
            fixture.detectChanges();
            await fixture.whenStable();
            expect(document.activeElement?.getAttribute('data-date')).toBe(MARCH_DATE_STRING);
        });

        it('uses a localized fallback when no explicit picker name is supplied', () => {
            const translate = TestBed.inject(TranslateService);
            translate.setTranslation('ru', { CALENDAR: { CHOOSE_DATE: 'Выберите дату' } });
            translate.use('ru').subscribe();
            fixture.componentRef.setInput('label', ' ');
            component['openDatePicker']();
            fixture.detectChanges();
            expect(document.getElementById(`${component.id()}-dialog`)?.getAttribute('aria-label')).toBe('Выберите дату');
        });

        it.each(['escape', 'selection'])('returns calendar focus to the date field after %s', action => {
            component.value.set(MARCH_DATE_STRING);
            fixture.detectChanges();
            component['openDatePicker']();
            fixture.detectChanges();
            const day = document
                .getElementById(`${component.id()}-dialog`)
                ?.querySelector<HTMLButtonElement>(`[data-date="${MARCH_DATE_STRING}"]`);
            if (day === undefined || day === null) {
                throw new Error('Expected selected calendar day to exist.');
            }
            day.focus();
            expect(document.activeElement).toBe(day);

            if (action === 'escape') {
                component['onOverlayKeydown'](new KeyboardEvent('keydown', { key: 'Escape' }));
            } else {
                day.click();
            }
            fixture.detectChanges();

            expect(component['isOpen']()).toBe(false);
            expect(document.activeElement).toBe(requireInputElement('input'));
            expect(component.value()).toBe(MARCH_DATE_STRING);
        });

        it('keeps focus on an outside control when closing the calendar', () => {
            const outside = document.createElement('button');
            document.body.append(outside);
            try {
                component['openDatePicker']();
                fixture.detectChanges();
                outside.focus();
                component['closeDatePicker']();
                fixture.detectChanges();

                expect(component['isOpen']()).toBe(false);
                expect(document.activeElement).toBe(outside);
            } finally {
                outside.remove();
            }
        });
    });
}

function registerCalendarTriggerFocusTests(): void {
    describe('calendar launcher focus', () => {
        it.each(['escape', 'selection', 'repeated open request'])('returns focus to the calendar button after %s', action => {
            fixture.componentRef.setInput('allowManualInput', true);
            fixture.componentRef.setInput('value', MARCH_DATE_STRING);
            fixture.detectChanges();
            const launcher = requireButtonElement('button[aria-haspopup="dialog"]');
            launcher.focus();
            launcher.click();
            if (action === 'repeated open request') {
                requireInputElement('input').dispatchEvent(
                    new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
                );
            }
            fixture.detectChanges();

            const day = document.querySelector<HTMLButtonElement>(`[data-date="${MARCH_DATE_STRING}"]`);
            if (day === null) {
                throw new Error('Expected the selected calendar day');
            }
            day.focus();
            expect(document.activeElement).toBe(day);
            if (action === 'selection') {
                day.click();
            } else {
                day.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            }
            fixture.detectChanges();

            expect(launcher.getAttribute('aria-expanded')).toBe('false');
            expect(document.activeElement).toBe(launcher);
            expect(component.value()).toBe(MARCH_DATE_STRING);
        });

        it('closes the picker on disable without focusing either disabled trigger', () => {
            const calendar = requireButtonElement('button[aria-haspopup="dialog"]');
            calendar.focus();
            calendar.click();
            fixture.detectChanges();
            const day = document.querySelector<HTMLButtonElement>('[role="gridcell"][tabindex="0"]');
            if (day === null) {
                throw new Error('Expected a focusable calendar day');
            }
            day.focus();
            expect(document.activeElement).toBe(day);
            const calendarFocus = vi.spyOn(calendar, 'focus');
            const field = requireInputElement('input');
            const fieldFocus = vi.spyOn(field, 'focus');

            fixture.componentRef.setInput('disabled', true);
            fixture.detectChanges();

            expect(component['disabled']()).toBe(true);
            expect(component['isOpen']()).toBe(false);
            expect(calendar.disabled).toBe(true);
            expect(field.disabled).toBe(true);
            expect(calendarFocus).not.toHaveBeenCalled();
            expect(fieldFocus).not.toHaveBeenCalled();
        });
    });
}

function registerInteractionTests(): void {
    describe('interaction', () => {
        it.each(['input', '.fd-ui-date-input__suffix'])('keeps the enclosing dialog open when escaping the calendar from %s', selector => {
            const dismissParent = vi.fn();
            const parent = document.createElement('div');
            parent.addEventListener('keydown', dismissParent);
            parent.append(host());
            component['openDatePicker']();
            fixture.detectChanges();

            const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
            requireElement(selector).dispatchEvent(escape);

            expect(component['isOpen']()).toBe(false);
            expect(escape.defaultPrevented).toBe(true);
            expect(dismissParent).not.toHaveBeenCalled();

            requireElement(selector).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            expect(dismissParent).toHaveBeenCalledOnce();
        });

        it('should not change value when selected date is null', () => {
            component.value.set(MARCH_DATE_STRING);
            fixture.detectChanges();

            component['onDateSelect'](null);

            expect(component['internalValue']()?.getDate()).toBe(TEST_DAY);
            expect(component.value()).toBe(MARCH_DATE_STRING);
        });

        it('should open date picker from keyboard and close with escape', () => {
            const openEvent = new KeyboardEvent('keydown', { key: 'Enter' });
            const openPreventDefaultSpy = vi.spyOn(openEvent, 'preventDefault');

            component['onInputKeydown'](openEvent);

            expect(openPreventDefaultSpy).toHaveBeenCalled();
            expect(component['isOpen']()).toBe(true);
            expect(component['isFocused']()).toBe(true);

            const closeEvent = new KeyboardEvent('keydown', { key: 'Escape' });
            const closePreventDefaultSpy = vi.spyOn(closeEvent, 'preventDefault');
            component['onInputKeydown'](closeEvent);

            expect(closePreventDefaultSpy).toHaveBeenCalled();
            expect(component['isOpen']()).toBe(false);
        });

        it('should close date picker from overlay escape', () => {
            component['openDatePicker']();
            const event = new KeyboardEvent('keydown', { key: 'Escape' });
            const preventDefaultSpy = vi.spyOn(event, 'preventDefault');

            component['onOverlayKeydown'](event);

            expect(preventDefaultSpy).toHaveBeenCalled();
            expect(component['isOpen']()).toBe(false);
        });

        it('should ignore unsupported overlay key', () => {
            component['openDatePicker']();

            component['onOverlayKeydown'](new KeyboardEvent('keydown', { key: 'ArrowDown' }));

            expect(component['isOpen']()).toBe(true);
        });

        it('should update display month when calendar emits a value', () => {
            const nextMonth = new Date(TEST_YEAR, JUNE_INDEX, JUNE_DAY);

            component['onDisplayMonthChange'](nextMonth);

            expect(component['displayMonth']()).toBe(nextMonth);
        });

        it('should ignore null display month changes', () => {
            const initialMonth = component['displayMonth']();

            component['onDisplayMonthChange'](null);

            expect(component['displayMonth']()).toBe(initialMonth);
        });
    });
}

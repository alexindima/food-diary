import { type AutofillEvent, AutofillMonitor } from '@angular/cdk/text-field';
import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { disabled, form, FormField } from '@angular/forms/signals';
import { By } from '@angular/platform-browser';
import { Subject } from 'rxjs';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { FdUiInputComponent } from './fd-ui-input';
import { FD_UI_INPUT_AUTOFILL_SYNC_DELAYS_MS } from './fd-ui-input.tokens';

@Component({
    template: '<fd-ui-input [formField]="inputForm.value" />',
    imports: [FdUiInputComponent, FormField],
})
class TestHostComponent {
    public readonly formModel = signal({
        isDisabled: false,
        value: '',
    });
    public readonly inputForm = form(this.formModel, path => {
        disabled(path.value, { when: context => context.valueOf(path.isDisabled) });
    });
}

@Component({
    template: '<fd-ui-input id="qa-email" label="Email" />',
    imports: [FdUiInputComponent],
})
class ExplicitIdHostComponent {}

@Component({
    imports: [FdUiInputComponent],
    template: `
        <fd-ui-input
            label="Search"
            suffixButtonIcon="close"
            suffixButtonAriaLabel="Clear search"
            (suffixButtonClicked)="clears = clears + 1"
        >
            <button fdInputSuffix type="button" (click)="scans = scans + 1">Scan barcode</button>
            <a fdInputSuffix href="#scanner-help" tabindex="0">Scanner help</a>
        </fd-ui-input>
    `,
})
class ProjectedSuffixHostComponent {
    public clears = 0;
    public scans = 0;
}

type InputTestContext = {
    component: FdUiInputComponent;
    el: HTMLElement;
    fixture: ComponentFixture<FdUiInputComponent>;
    input: () => HTMLInputElement;
};
type InputHostTestContext = {
    hostComponent: TestHostComponent;
    hostFixture: ComponentFixture<TestHostComponent>;
    input: () => HTMLInputElement;
};

async function setupInputAsync(): Promise<InputTestContext> {
    await TestBed.configureTestingModule({
        imports: [FdUiInputComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(FdUiInputComponent);
    const component = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    const input = (): HTMLInputElement => requireInput(el);
    fixture.detectChanges();

    return { component, el, fixture, input };
}

async function setupInputHostAsync(): Promise<InputHostTestContext> {
    await TestBed.configureTestingModule({
        imports: [TestHostComponent],
    }).compileComponents();

    const hostFixture = TestBed.createComponent(TestHostComponent);
    const hostComponent = hostFixture.componentInstance;
    const input = (): HTMLInputElement => requireInput(hostFixture.nativeElement as HTMLElement);
    hostFixture.detectChanges();

    return { hostComponent, hostFixture, input };
}

function requireInput(host: HTMLElement): HTMLInputElement {
    const input = host.querySelector<HTMLInputElement>('.fd-ui-input__control');
    if (input === null) {
        throw new Error('Expected fd-ui input control to exist.');
    }

    return input;
}

const NORMALIZED_MAX_HOURS = 23;
const FRACTIONAL_HOURS = 1.5;
const NEGATIVE_FRACTIONAL_VALUE = -1.5;

describe('FdUiInputComponent browser form metadata', () => {
    it.each(['button', 'svg'])('keeps a projected %s action and the clear action independent without stealing focus', async target => {
        await TestBed.configureTestingModule({ imports: [ProjectedSuffixHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(ProjectedSuffixHostComponent);
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const focus = vi.spyOn(requireInput(element), 'focus');

        const scanner = element.querySelector<HTMLButtonElement>('.fd-ui-input__control-wrap [fdInputSuffix]');
        if (scanner === null) {
            throw new Error('Expected the projected barcode scanner action.');
        }
        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        scanner.append(icon);
        (target === 'svg' ? icon : scanner).dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(fixture.componentInstance.scans).toBe(1);
        expect(fixture.componentInstance.clears).toBe(0);

        element.querySelector<HTMLButtonElement>('.fd-ui-input__suffix')?.click();
        expect(fixture.componentInstance.clears).toBe(1);
        expect(fixture.componentInstance.scans).toBe(1);
        expect(focus).not.toHaveBeenCalled();
    });

    it('serializes a stable field name and disables correction for account identifiers', async () => {
        const { fixture, input, el } = await setupInputAsync();
        fixture.componentRef.setInput('id', 'account-email');
        fixture.componentRef.setInput('type', 'email');
        fixture.componentRef.setInput('autocomplete', 'username');
        fixture.componentRef.setInput('label', 'Account email');
        fixture.detectChanges();

        expect(input().name, 'Native form serialization must include the stable input name').toBe('account-email');
        expect(input().getAttribute('spellcheck')).toBe('false');
        expect(input().getAttribute('autocapitalize')).toBe('off');
        expect(input().getAttribute('autocorrect')).toBe('off');
        const nativeForm = document.createElement('form');
        nativeForm.append(el);
        input().value = 'user@example.test';
        expect(new FormData(nativeForm).get('account-email')).toBe('user@example.test');
    });

    it('keeps text correction available for ordinary prose', async () => {
        const { input } = await setupInputAsync();
        expect(input().getAttribute('spellcheck')).not.toBe('false');
        expect(input().getAttribute('autocapitalize')).not.toBe('off');
        expect(input().getAttribute('autocorrect')).not.toBe('off');
    });
});

describe('FdUiInputComponent Signal Forms touch', () => {
    it('marks the bound field touched when the native input loses focus', async () => {
        const { hostComponent, hostFixture, input } = await setupInputHostAsync();
        expect(hostComponent.inputForm.value().touched()).toBe(false);

        input().dispatchEvent(new FocusEvent('blur'));
        hostFixture.detectChanges();

        expect(hostComponent.inputForm.value().touched()).toBe(true);
    });
});

describe('FdUiInputComponent', () => {
    it('keeps repeated normalized numeric edits consistent in the control and emitted value', async () => {
        const { component, fixture, input } = await setupInputAsync();
        fixture.componentRef.setInput('type', 'number');
        fixture.componentRef.setInput('value', 1);
        fixture.componentRef.setInput('numberNormalizer', (value: number | null) =>
            Math.trunc(Math.max(1, Math.min(NORMALIZED_MAX_HOURS, value ?? 1))),
        );
        fixture.detectChanges();
        const changed = vi.fn();
        component.value.subscribe(changed);

        for (const [raw, expected] of [
            ['-1', 1],
            ['-2', 1],
            ['24', NORMALIZED_MAX_HOURS],
            ['25', NORMALIZED_MAX_HOURS],
            ['1.5', 1],
            ['', 1],
        ] as const) {
            input().value = raw;
            input().dispatchEvent(new Event('input'));
            fixture.detectChanges();
            expect(component.value()).toBe(expected);
            expect(input().value).toBe(String(expected));
        }
        expect(changed).not.toHaveBeenCalledWith(-1);
        expect(changed).not.toHaveBeenCalledWith(FRACTIONAL_HOURS);
    });

    it('preserves unconstrained numeric input by default', async () => {
        const { component, fixture, input } = await setupInputAsync();
        fixture.componentRef.setInput('type', 'number');
        fixture.detectChanges();
        input().value = '-1.5';
        input().dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(component.value()).toBe(NEGATIVE_FRACTIONAL_VALUE);
        expect(input().value).toBe('-1.5');
    });
});

it('keeps a tinted icon, unit and empty hint when a measurement is cleared and blurred', async () => {
    const { el, fixture, input, component } = await setupInputAsync();
    fixture.componentRef.setInput('label', 'Weight');
    fixture.componentRef.setInput('floatLabel', 'always');
    fixture.componentRef.setInput('prefixIcon', 'monitor_weight');
    fixture.componentRef.setInput('prefixIconColor', 'var(--fd-color-teal-500)');
    fixture.componentRef.setInput('suffixText', 'kg');
    fixture.componentRef.setInput('placeholder', '—');
    fixture.componentRef.setInput('type', 'number');
    fixture.componentRef.setInput('localizedNumber', true);
    fixture.detectChanges();

    const control = input();
    control.focus();
    control.value = '64,2';
    control.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(control.getAttribute('placeholder')).toBeNull();
    control.value = '';
    control.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(control.placeholder).toBe('—');
    control.blur();
    fixture.detectChanges();

    expect(component.value()).toBeNull();
    expect(control.value).toBe('');
    expect(control.placeholder).toBe('—');
    expect(el.querySelector('.fd-ui-input--floating')).toBeInstanceOf(HTMLElement);
    expect(el.querySelector('.fd-ui-input__unit')?.textContent).toBe('kg');
    expect(control.getAttribute('aria-describedby')).toBe(`${control.id}-unit`);
    const prefix = el.querySelector<HTMLElement>('.fd-ui-input__prefix');
    expect(prefix?.style.color).toBe('var(--fd-color-teal-500)');
    fixture.componentRef.setInput('prefixIconColor', null);
    fixture.detectChanges();
    expect(prefix?.style.color).toBe('');
});

describe('FdUiInputComponent rendering', () => {
    it('applies an opt-in minimum to native numeric validity and removes it when unset', async () => {
        const { fixture, input } = await setupInputAsync();
        fixture.componentRef.setInput('type', 'number');
        fixture.componentRef.setInput('minimum', 1);
        fixture.detectChanges();
        expect(input().min).toBe('1');
        input().value = '0';
        expect(input().validity.rangeUnderflow).toBe(true);
        input().value = '1';
        expect(input().validity.rangeUnderflow).toBe(false);

        fixture.componentRef.setInput('minimum', undefined);
        fixture.detectChanges();
        input().value = '0';
        expect(input().hasAttribute('min')).toBe(false);
        expect(input().validity.rangeUnderflow).toBe(false);
    });

    it('associates the label with the native control when an explicit id is supplied', async () => {
        await TestBed.configureTestingModule({ imports: [ExplicitIdHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(ExplicitIdHostComponent);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const control = requireInput(root);
        const label = root.querySelector<HTMLLabelElement>('label');

        expect(control.id).toBe('qa-email');
        expect(root.querySelectorAll('#qa-email')).toHaveLength(1);
        expect(label?.control).toBe(control);
    });

    it('should render label when provided', async () => {
        const { el, fixture } = await setupInputAsync();
        fixture.componentRef.setInput('label', 'Username');
        fixture.detectChanges();

        const label = el.querySelector('.fd-ui-input__label-text');
        expect(label).toBeTruthy();
        expect(label?.textContent).toBe('Username');
    });

    it('should show required asterisk when required', async () => {
        const { el, fixture } = await setupInputAsync();
        fixture.componentRef.setInput('label', 'Email');
        fixture.componentRef.setInput('required', true);
        fixture.detectChanges();

        const asterisk = el.querySelector('.fd-ui-input__required');
        expect(asterisk).toBeTruthy();
        expect(asterisk?.textContent).toBe('*');
    });

    it('should render prefix icon', async () => {
        const { el, fixture } = await setupInputAsync();
        fixture.componentRef.setInput('prefixIcon', 'search');
        fixture.detectChanges();

        const prefix = el.querySelector<HTMLElement>('.fd-ui-input__prefix');
        expect(prefix?.style.color).toBe('');
        expect(prefix?.getAttribute('aria-hidden')).toBe('true');
    });

    it('should display error message', async () => {
        const { el, fixture } = await setupInputAsync();
        fixture.componentRef.setInput('error', 'Field is required');
        fixture.detectChanges();

        const wrapper = el.querySelector('.fd-ui-input');
        const errorEl = el.querySelector('.fd-ui-input__error');
        expect(wrapper?.classList).toContain('fd-ui-input--has-error');
        expect(errorEl).toBeTruthy();
        expect(errorEl?.textContent).toBe('Field is required');
    });

    it('should not apply error state when error is omitted', async () => {
        const { el } = await setupInputAsync();

        const wrapper = el.querySelector('.fd-ui-input');
        const errorEl = el.querySelector('.fd-ui-input__error');
        expect(wrapper?.classList).not.toContain('fd-ui-input--has-error');
        expect(errorEl).toBeNull();
    });

    it('should not apply error state for blank error text', async () => {
        const { el, fixture } = await setupInputAsync();
        fixture.componentRef.setInput('error', '   ');
        fixture.detectChanges();

        const wrapper = el.querySelector('.fd-ui-input');
        const errorEl = el.querySelector('.fd-ui-input__error');
        expect(wrapper?.classList).not.toContain('fd-ui-input--has-error');
        expect(errorEl).toBeNull();
    });
});

describe('FdUiInputComponent suffix button', () => {
    it('should render suffix button with icon', async () => {
        const { el, fixture } = await setupInputAsync();
        fixture.componentRef.setInput('suffixButtonIcon', 'visibility');
        fixture.detectChanges();

        const suffix = el.querySelector('.fd-ui-input__suffix');
        expect(suffix).toBeTruthy();
    });

    it('should emit suffixButtonClicked when suffix button clicked', async () => {
        const { component, el, fixture } = await setupInputAsync();
        fixture.componentRef.setInput('suffixButtonIcon', 'visibility');
        fixture.detectChanges();

        const spy = vi.spyOn(component['suffixButtonClicked'], 'emit');
        const button = el.querySelector<HTMLButtonElement>('.fd-ui-input__suffix');
        expect(button).toBeTruthy();
        button?.click();

        expect(spy).toHaveBeenCalled();
    });

    it('should not emit suffixButtonClicked when disabled', async () => {
        const { component, el, fixture } = await setupInputAsync();
        fixture.componentRef.setInput('suffixButtonIcon', 'visibility');
        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();

        const spy = vi.spyOn(component['suffixButtonClicked'], 'emit');
        const button = el.querySelector<HTMLButtonElement>('.fd-ui-input__suffix');
        expect(button).toBeTruthy();
        button?.click();

        expect(spy).not.toHaveBeenCalled();
    });
});

describe('FdUiInputComponent signal form control', () => {
    it('should write value from model', async () => {
        const { component, fixture, input } = await setupInputAsync();
        component.value.set('hello');
        fixture.detectChanges();

        expect(input().value).toBe('hello');
    });

    it('should update value on input event', async () => {
        const { component, input } = await setupInputAsync();

        const inputEl = input();
        inputEl.value = 'test';
        inputEl.dispatchEvent(new Event('input'));

        expect(component.value()).toBe('test');
    });

    it('should mark touched on blur', async () => {
        const { component, input } = await setupInputAsync();

        input().dispatchEvent(new Event('blur'));

        expect(component.touched()).toBe(true);
    });

    it('keeps the existing value and ignores input events while disabled', async () => {
        const { component, fixture, input } = await setupInputAsync();
        fixture.componentRef.setInput('value', 'original');
        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();
        const changed = vi.fn();
        component.value.subscribe(changed);
        const field = input();
        expect(field.disabled).toBe(true);
        field.value = 'blocked';
        field.dispatchEvent(new Event('input'));

        expect(component.value()).toBe('original');
        expect(changed).not.toHaveBeenCalled();
    });
});

describe('FdUiInputComponent floating label', () => {
    it('should not reserve floating-label space when label is omitted', async () => {
        const { el, fixture, input } = await setupInputAsync();
        fixture.componentRef.setInput('placeholder', 'Search');
        fixture.detectChanges();

        input().dispatchEvent(new Event('focus'));
        fixture.detectChanges();

        const wrapper = el.querySelector('.fd-ui-input');
        expect(wrapper?.classList).not.toContain('fd-ui-input--floating');
        expect(input().getAttribute('placeholder')).toBe('Search');
    });

    it('should float label when focused', async () => {
        const { el, fixture, input } = await setupInputAsync();
        fixture.componentRef.setInput('label', 'Name');
        fixture.detectChanges();

        input().dispatchEvent(new Event('focus'));
        fixture.detectChanges();

        const wrapper = el.querySelector('.fd-ui-input');
        expect(wrapper?.classList).toContain('fd-ui-input--floating');
    });

    it('should float label when has value', async () => {
        const { component, el, fixture } = await setupInputAsync();
        fixture.componentRef.setInput('label', 'Name');
        component.value.set('something');
        fixture.detectChanges();

        const wrapper = el.querySelector('.fd-ui-input');
        expect(wrapper?.classList).toContain('fd-ui-input--floating');
    });

    it('should float label when native input has autofilled value before focus', async () => {
        const { el, fixture, input } = await setupInputAsync();
        fixture.componentRef.setInput('label', 'Email');
        fixture.detectChanges();

        const inputEl = input();
        inputEl.value = 'autofilled@example.com';
        inputEl.dispatchEvent(new Event('focus'));
        fixture.detectChanges();

        const wrapper = el.querySelector('.fd-ui-input');
        expect(wrapper?.classList).toContain('fd-ui-input--floating');
    });
});

describe('FdUiInputComponent attributes', () => {
    it('should show placeholder only when focused and empty', async () => {
        const { component, fixture, input } = await setupInputAsync();
        fixture.componentRef.setInput('placeholder', 'Enter text');
        fixture.detectChanges();

        const inputEl = input();
        expect(inputEl.getAttribute('placeholder')).toBeNull();

        inputEl.dispatchEvent(new Event('focus'));
        fixture.detectChanges();
        expect(inputEl.getAttribute('placeholder')).toBe('Enter text');

        component.value.set('x');
        fixture.detectChanges();
        expect(inputEl.getAttribute('placeholder')).toBeNull();
    });

    it('should apply size class', async () => {
        const { el, fixture } = await setupInputAsync();
        fixture.componentRef.setInput('size', 'lg');
        fixture.detectChanges();

        const wrapper = el.querySelector('.fd-ui-input');
        expect(wrapper?.classList).toContain('fd-ui-input--size-lg');
    });

    it.each([
        { property: 'type', value: 'password', attribute: 'type' },
        { property: 'autocomplete', value: 'current-password', attribute: 'autocomplete' },
        { property: 'autocomplete', value: 'username webauthn', attribute: 'autocomplete' },
        { property: 'label', value: 'Email', attribute: 'aria-label' },
    ])('forwards $property to the native $attribute attribute', async ({ property, value, attribute }) => {
        const { fixture, input } = await setupInputAsync();
        fixture.componentRef.setInput(property, value);
        fixture.detectChanges();
        expect(input().getAttribute(attribute)).toBe(value);
    });

    it('should prefer explicit aria label over visible label', async () => {
        const { fixture, input } = await setupInputAsync();
        fixture.componentRef.setInput('label', 'Visible label');
        fixture.componentRef.setInput('ariaLabel', 'Accessible label');
        fixture.detectChanges();

        expect(input().getAttribute('aria-label')).toBe('Accessible label');
    });
});

describe('FdUiInputComponent with TestHost', () => {
    it('should write value from Signal Form field', async () => {
        const { hostComponent, hostFixture, input } = await setupInputHostAsync();
        hostComponent['formModel'].update(value => ({
            ...value,
            value: 'from form',
        }));
        hostFixture.detectChanges();

        expect(input().value).toBe('from form');
    });

    it.each([
        { title: 'should propagate input value to Signal Form field', event: 'input', value: 'typed' },
        { title: 'should sync native autofilled value to Signal Form field on focus', event: 'focus', value: 'autofilled@example.com' },
    ])('$title', async ({ event, value }) => {
        const { hostComponent, hostFixture, input } = await setupInputHostAsync();
        const inputEl = input();
        inputEl.value = value;
        inputEl.dispatchEvent(new Event(event));
        hostFixture.detectChanges();

        expect(hostComponent['formModel']().value).toBe(value);
    });

    it('should mark control as touched on blur', async () => {
        const { hostFixture, input } = await setupInputHostAsync();
        const component = hostFixture.debugElement.query(By.directive(FdUiInputComponent)).componentInstance as FdUiInputComponent;
        expect(component.touched()).toBe(false);

        input().dispatchEvent(new Event('blur'));
        hostFixture.detectChanges();

        expect(component.touched()).toBe(true);
    });

    it('should disable input when Signal Form field is disabled', async () => {
        const { hostComponent, hostFixture, input } = await setupInputHostAsync();
        hostComponent['formModel'].update(value => ({
            ...value,
            isDisabled: true,
        }));
        hostFixture.detectChanges();

        expect(input().disabled).toBe(true);
    });
});

describe('Measurement input options', () => {
    it('preserves comma decimals and exposes the unit as a description', async () => {
        const { fixture, component, el, input } = await setupInputAsync();
        fixture.componentRef.setInput('suffixText', 'kg');
        fixture.componentRef.setInput('inputMode', 'decimal');
        fixture.detectChanges();
        input().value = '78,2';
        input().dispatchEvent(new Event('input'));
        expect(component.value()).toBe('78,2');
        expect(input().getAttribute('inputmode')).toBe('decimal');
        expect(input().getAttribute('aria-describedby')).toBe(`${component.id()}-unit`);
        expect(el.querySelector('.fd-ui-input__unit')?.textContent).toBe('kg');
    });
    it('hides only the visual required indicator', async () => {
        const { fixture, el, input } = await setupInputAsync();
        fixture.componentRef.setInput('label', 'Weight');
        fixture.componentRef.setInput('required', true);
        fixture.componentRef.setInput('showRequiredIndicator', false);
        fixture.detectChanges();
        expect(input().required).toBe(true);
        expect(el.querySelector('.fd-ui-input__required')).toBeNull();
    });
    it('selects an existing text value on focus only when requested', async () => {
        const { fixture, input } = await setupInputAsync();
        const select = vi.spyOn(input(), 'select');
        input().dispatchEvent(new Event('focus'));
        expect(select).not.toHaveBeenCalled();
        fixture.componentRef.setInput('selectOnFocus', true);
        fixture.componentRef.setInput('value', '78.2');
        fixture.detectChanges();
        input().dispatchEvent(new Event('focus'));
        expect(select).toHaveBeenCalledOnce();
        expect(input().selectionStart).toBe(0);
        expect(input().selectionEnd).toBe(input().value.length);
    });
});

@Component({
    template: '<fd-ui-input type="number" [formField]="amount" />',
    imports: [FdUiInputComponent, FormField],
})
class NumericInputHostComponent {
    public readonly amountModel = signal<number | null>(null);
    public readonly amount = form(this.amountModel);
}

describe('FdUiInput numeric model contract', () => {
    it.each([
        { raw: '175.5', expected: 175.5 },
        { raw: '0', expected: 0 },
        { raw: '-2', expected: -2 },
        { raw: '1e2', expected: 100 },
        { raw: '', expected: null },
    ])('emits $expected for native numeric input $raw', async ({ raw, expected }) => {
        const { component, fixture, input } = await setupInputAsync();
        fixture.componentRef.setInput('type', 'number');
        fixture.detectChanges();
        input().value = raw;
        input().dispatchEvent(new Event('input', { bubbles: true }));
        expect(component.value()).toBe(expected);
    });

    it('synchronizes numeric autofill as a number and an empty value as null', async () => {
        const { component, fixture, input } = await setupInputAsync();
        fixture.componentRef.setInput('type', 'number');
        fixture.detectChanges();
        input().value = '175.5';
        input().dispatchEvent(new Event('focus'));
        expect(component.value()).toBe(Number('175.5'));
        input().value = '';
        input().dispatchEvent(new Event('focus'));
        expect(component.value()).toBeNull();
    });

    it('keeps the bound Signal Form numeric and marks it dirty through the native input', async () => {
        await TestBed.configureTestingModule({ imports: [NumericInputHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(NumericInputHostComponent);
        fixture.detectChanges();
        const input = requireInput(fixture.nativeElement as HTMLElement);
        input.value = '175.5';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        expect(fixture.componentInstance.amountModel()).toBe(Number('175.5'));
        expect(fixture.componentInstance.amount().dirty()).toBe(true);
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        expect(fixture.componentInstance.amountModel()).toBeNull();
    });
});

describe('FdUiInput unfinished native numeric drafts', () => {
    const committedAmount = 170;
    const replacementAmount = 180;

    it('preserves the model until a native bad input is intentionally cleared', async () => {
        const { component, fixture, input } = await setupInputAsync();
        fixture.componentRef.setInput('type', 'number');
        fixture.componentRef.setInput('preserveInvalidNumberDraft', true);
        fixture.componentRef.setInput('value', committedAmount);
        const invalidChanged = vi.fn();
        component.nativeNumberDraftInvalidChange.subscribe(invalidChanged);
        fixture.detectChanges();

        const field = input();
        const badInput = vi.spyOn(field.validity, 'badInput', 'get').mockReturnValue(true);
        field.value = '';
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('input', { bubbles: true }));
        expect(component.value()).toBe(committedAmount);
        expect(invalidChanged.mock.calls).toEqual([[true]]);

        badInput.mockRestore();
        field.dispatchEvent(new Event('input', { bubbles: true }));
        expect(component.value()).toBeNull();
        expect(invalidChanged.mock.calls).toEqual([[true], [false]]);
    });

    it('does not promote an unfinished focus sync and restores the current value on discard', async () => {
        const { component, fixture, input } = await setupInputAsync();
        fixture.componentRef.setInput('type', 'number');
        fixture.componentRef.setInput('preserveInvalidNumberDraft', true);
        fixture.componentRef.setInput('value', committedAmount);
        fixture.detectChanges();
        const invalidChanged = vi.fn();
        component.nativeNumberDraftInvalidChange.subscribe(invalidChanged);
        const field = input();
        const badInput = vi.spyOn(field.validity, 'badInput', 'get').mockReturnValue(true);
        field.value = '';
        field.dispatchEvent(new Event('focus'));
        expect(component.value()).toBe(committedAmount);
        expect(invalidChanged.mock.calls).toEqual([[true]]);

        badInput.mockRestore();
        field.dispatchEvent(new Event('focus'));
        fixture.componentRef.setInput('value', replacementAmount);
        fixture.detectChanges();
        expect(field.value).toBe('');
        component.resetNativeNumberDraft();
        component.resetNativeNumberDraft();
        expect(field.value).toBe(String(replacementAmount));
        expect(invalidChanged.mock.calls).toEqual([[true], [false]]);
    });

    it('restores an empty numeric model without converting a text input', async () => {
        const { component, fixture, input } = await setupInputAsync();
        fixture.componentRef.setInput('preserveInvalidNumberDraft', true);
        fixture.detectChanges();
        const field = input();
        const invalidChanged = vi.fn();
        component.nativeNumberDraftInvalidChange.subscribe(invalidChanged);
        field.value = 'native text';
        field.dispatchEvent(new Event('input', { bubbles: true }));
        expect(component.value()).toBe('native text');
        expect(invalidChanged).not.toHaveBeenCalled();

        fixture.componentRef.setInput('type', 'number');
        fixture.componentRef.setInput('value', null);
        fixture.detectChanges();
        const badInput = vi.spyOn(field.validity, 'badInput', 'get').mockReturnValue(true);
        field.dispatchEvent(new Event('input', { bubbles: true }));
        badInput.mockRestore();
        component.resetNativeNumberDraft();
        expect(field.value).toBe('');
        expect(component.value()).toBeNull();
        expect(invalidChanged.mock.calls).toEqual([[true], [false]]);
    });
});

it('shows an empty placeholder without focus when floatLabel is always and does not write a value', async () => {
    const { fixture, input, component } = await setupInputAsync();
    fixture.componentRef.setInput('label', 'Calories');
    fixture.componentRef.setInput('placeholder', '0');
    fixture.componentRef.setInput('floatLabel', 'always');
    fixture.detectChanges();
    expect(input().placeholder).toBe('0');
    expect(input().value).toBe('');
    expect(component.value()).not.toBe(0);
    fixture.componentRef.setInput('floatLabel', 'auto');
    fixture.detectChanges();
    expect(input().getAttribute('placeholder')).toBeNull();
});

const LOCALIZED_POSITIVE = 10.5;
const LOCALIZED_NEGATIVE = -2.5;
const CONVERTED_VALUE = 3;

describe('FdUiInputComponent localized numbers', () => {
    it.each([
        ['10,5', LOCALIZED_POSITIVE],
        ['10.5', LOCALIZED_POSITIVE],
        ['0', 0],
        ['-2,5', LOCALIZED_NEGATIVE],
        ['', null],
    ])('parses %s without losing the entered text', async (raw, expected) => {
        const { fixture, input, component } = await setupInputAsync();
        fixture.componentRef.setInput('type', 'number');
        fixture.componentRef.setInput('localizedNumber', true);
        fixture.detectChanges();
        input().value = raw;
        input().dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(component.value()).toBe(expected);
        expect(input().value).toBe(raw);
        expect(input().type).toBe('text');
        expect(input().inputMode).toBe('decimal');
    });

    it.each(['abc', '1,2,3', 'Infinity', '0x10'])('keeps invalid %s distinguishable from an empty optional field', async raw => {
        const { fixture, input, component } = await setupInputAsync();
        fixture.componentRef.setInput('type', 'number');
        fixture.componentRef.setInput('localizedNumber', true);
        fixture.detectChanges();
        input().value = raw;
        input().dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(component.value()).toBeNaN();
        expect(input().value).toBe(raw);
    });

    it('preserves a trailing comma while typing and still applies programmatic conversions', async () => {
        const { fixture, input, component } = await setupInputAsync();
        fixture.componentRef.setInput('type', 'number');
        fixture.componentRef.setInput('localizedNumber', true);
        fixture.detectChanges();
        for (const raw of ['1', '1,', '1,5']) {
            input().value = raw;
            input().dispatchEvent(new Event('input'));
            fixture.detectChanges();
            expect(input().value).toBe(raw);
        }
        component.value.set(CONVERTED_VALUE);
        fixture.detectChanges();
        expect(input().value).toBe('3');
    });
});

describe('FdUiInputComponent delayed browser autofill', () => {
    it('accepts only the input autofill animation and mirrors a native background update to the model', async () => {
        const { component, fixture, input } = await setupInputAsync();
        const control = input();
        const changed = vi.fn();
        component.value.subscribe(changed);
        control.value = 'restored@example.test';

        dispatchAnimation(control, 'unrelated-decoration');
        fixture.detectChanges();
        expect(component.readNativeValue()).toBe('restored@example.test');
        expect(component.value()).toBeNull();
        expect(changed).not.toHaveBeenCalled();

        dispatchAnimation(control, 'fd-ui-input-autofill-start');
        fixture.detectChanges();
        expect(changed).toHaveBeenCalledExactlyOnceWith('restored@example.test');
        expect(control.value).toBe('restored@example.test');
    });

    it('captures late native values and releases both the autofill subscription and the monitored input on destroy', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        onTestFinished(() => {
            vi.useRealTimers();
        });
        const autofill = new Subject<AutofillEvent>();
        const stopMonitoring = vi.fn();
        const delay = 50;
        TestBed.configureTestingModule({
            providers: [
                { provide: AutofillMonitor, useValue: { monitor: vi.fn(() => autofill), stopMonitoring } },
                { provide: FD_UI_INPUT_AUTOFILL_SYNC_DELAYS_MS, useValue: [delay] },
            ],
        });
        const { component, fixture, input } = await setupInputAsync();
        const control = input();
        const changed = vi.fn();
        component.value.subscribe(changed);
        expect(autofill.observed).toBe(true);

        control.value = 'initial native autofill';
        await vi.advanceTimersByTimeAsync(delay);
        expect(changed).toHaveBeenCalledExactlyOnceWith('initial native autofill');
        fixture.detectChanges();

        autofill.next({ target: control, isAutofilled: true });
        control.value = 'late native autofill';
        expect(changed).toHaveBeenCalledExactlyOnceWith('initial native autofill');
        await vi.advanceTimersByTimeAsync(0);
        expect(changed.mock.calls).toEqual([['initial native autofill'], ['late native autofill']]);

        autofill.next({ target: control, isAutofilled: true });
        expect(stopMonitoring).not.toHaveBeenCalled();
        fixture.destroy();
        expect(stopMonitoring).toHaveBeenCalledExactlyOnceWith(control);
        control.value = 'native update after disposal';
        await vi.advanceTimersByTimeAsync(delay);
        expect(autofill.observed).toBe(false);
        expect(changed.mock.calls).toEqual([['initial native autofill'], ['late native autofill']]);
    });

    it('does not publish an autofill value received while disabled', async () => {
        const { component, fixture, input } = await setupInputAsync();
        fixture.componentRef.setInput('disabled', true);
        fixture.componentRef.setInput('value', 'original@example.test');
        fixture.detectChanges();
        const changed = vi.fn();
        component.value.subscribe(changed);
        const control = input();
        control.value = 'autofilled@example.test';

        dispatchAnimation(control, 'fd-ui-input-autofill-start');
        fixture.detectChanges();

        expect(control.disabled).toBe(true);
        expect(component.value()).toBe('original@example.test');
        expect(changed).not.toHaveBeenCalled();
    });
});

it.each([
    { nativeUpdate: null, expectedEvents: [] },
    { nativeUpdate: 'autofilled@example.test', expectedEvents: [['autofilled@example.test']] },
])('distinguishes a pending model render from a native update: $nativeUpdate', async ({ nativeUpdate, expectedEvents }) => {
    const { component, fixture, input } = await setupInputAsync();
    const replacement = 'replacement@example.test';
    fixture.componentRef.setInput('value', 'previous@example.test');
    fixture.detectChanges();
    const field = input();
    const changed = vi.fn();
    component.value.subscribe(changed);

    fixture.componentRef.setInput('value', replacement);
    if (nativeUpdate !== null) {
        field.value = nativeUpdate;
    }
    field.dispatchEvent(new Event('focus'));
    fixture.detectChanges();

    expect(component.value()).toBe(nativeUpdate ?? replacement);
    expect(field.value).toBe(nativeUpdate ?? replacement);
    expect(changed.mock.calls).toEqual(expectedEvents);
});

describe('FdUiInputComponent rendered focused and cleared controls', () => {
    it('allows a form to request focus before or after rendering the field', () => {
        const fixture = TestBed.createComponent(FdUiInputComponent);
        const component = fixture.componentInstance;
        expect(() => {
            component.focus();
        }).not.toThrow();
        fixture.detectChanges();
        component.focus();
        expect(document.activeElement).toBe(requireInput(fixture.nativeElement as HTMLElement));
    });

    it('focuses through the control frame and programmatic contract only while enabled', async () => {
        const { component, fixture, input, el } = await setupInputAsync();
        const frame = el.querySelector<HTMLElement>('.fd-ui-input__control-wrap');
        if (frame === null) {
            throw new Error('Expected the input control frame.');
        }
        frame.click();
        expect(document.activeElement).toBe(input());
        input().blur();
        component.focus();
        expect(document.activeElement).toBe(input());
        input().blur();

        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();
        const nativeFocus = vi.spyOn(input(), 'focus');
        frame.click();
        component.focus();
        expect(document.activeElement).not.toBe(input());
        expect(nativeFocus).not.toHaveBeenCalled();
    });

    it('ignores a suffix activation queued as the consumer removes that action', async () => {
        const { component, fixture, el } = await setupInputAsync();
        fixture.componentRef.setInput('suffixButtonIcon', 'close');
        fixture.detectChanges();
        const button = el.querySelector<HTMLButtonElement>('.fd-ui-input__suffix');
        expect(button).not.toBeNull();
        const action = vi.fn();
        component.suffixButtonClicked.subscribe(action);

        fixture.componentRef.setInput('suffixButtonIcon', undefined);
        button?.click();
        fixture.detectChanges();

        expect(action).not.toHaveBeenCalled();
        expect(el.querySelector('.fd-ui-input__suffix')).toBeNull();
    });

    it('renders an empty native number field when normalization clears its value', async () => {
        const { component, fixture, input } = await setupInputAsync();
        const normalizer = vi.fn(() => null);
        fixture.componentRef.setInput('type', 'number');
        fixture.componentRef.setInput('value', NORMALIZED_MAX_HOURS);
        fixture.componentRef.setInput('numberNormalizer', normalizer);
        fixture.detectChanges();
        const control = input();
        const changed = vi.fn();
        component.value.subscribe(changed);
        control.value = '-1';
        control.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        expect(normalizer).toHaveBeenCalledExactlyOnceWith(-1);
        expect(changed).toHaveBeenCalledExactlyOnceWith(null);
        expect(control.value).toBe('');
    });
});

it('does not move focus to projected help when a fieldset disables the native textbox', async () => {
    await TestBed.configureTestingModule({ imports: [ProjectedSuffixHostComponent] }).compileComponents();
    const fixture = TestBed.createComponent(ProjectedSuffixHostComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const fieldset = document.createElement('fieldset');
    fieldset.disabled = true;
    document.body.append(fieldset);
    fieldset.append(root);
    onTestFinished(() => {
        fieldset.remove();
    });
    const input = requireInput(root);
    const help = root.querySelector<HTMLElement>('[href="#scanner-help"]');
    const component = fixture.debugElement.query(By.directive(FdUiInputComponent)).componentInstance as FdUiInputComponent;
    expect(input.matches(':disabled')).toBe(true);
    expect(help).not.toBeNull();
    expect(help?.matches(':disabled')).toBe(false);
    help?.focus();
    expect(document.activeElement).toBe(help);
    help?.blur();

    component.focus();

    expect(document.activeElement).not.toBe(help);
    expect(document.activeElement).not.toBe(input);
});

function dispatchAnimation(control: HTMLInputElement, name: string): void {
    const event = new Event('animationstart', { bubbles: true });
    Object.defineProperty(event, 'animationName', { value: name });
    control.dispatchEvent(event);
}

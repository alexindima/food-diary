import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { disabled, form, FormField } from '@angular/forms/signals';
import { By } from '@angular/platform-browser';
import { describe, expect, it, vi } from 'vitest';

import { FdUiTextareaComponent } from './fd-ui-textarea';

const NUMERIC_VALUE = 42;
const TEXTAREA_ROWS = 8;

@Component({
    template: '<fd-ui-textarea [formField]="textareaForm.value" />',
    imports: [FdUiTextareaComponent, FormField],
})
class TestHostComponent {
    public readonly formModel = signal({
        isDisabled: false,
        value: '',
    });
    public readonly textareaForm = form(this.formModel, path => {
        disabled(path.value, { when: context => context.valueOf(path.isDisabled) });
    });
}

@Component({
    template: '<fd-ui-textarea id="notes-field" label="Notes" />',
    imports: [FdUiTextareaComponent],
})
class LabeledTextareaHostComponent {}

type TextareaTestContext = {
    component: FdUiTextareaComponent;
    el: HTMLElement;
    fixture: ComponentFixture<FdUiTextareaComponent>;
    textarea: () => HTMLTextAreaElement;
};
type TextareaHostTestContext = {
    hostComponent: TestHostComponent;
    hostFixture: ComponentFixture<TestHostComponent>;
    textarea: () => HTMLTextAreaElement;
};

async function setupTextareaAsync(): Promise<TextareaTestContext> {
    await TestBed.configureTestingModule({
        imports: [FdUiTextareaComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(FdUiTextareaComponent);
    const component = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    const textarea = (): HTMLTextAreaElement => requireTextarea(el);
    fixture.detectChanges();

    return { component, el, fixture, textarea };
}

async function setupTextareaHostAsync(): Promise<TextareaHostTestContext> {
    await TestBed.configureTestingModule({
        imports: [TestHostComponent],
    }).compileComponents();

    const hostFixture = TestBed.createComponent(TestHostComponent);
    const hostComponent = hostFixture.componentInstance;
    const textarea = (): HTMLTextAreaElement => requireTextarea(hostFixture.nativeElement as HTMLElement);
    hostFixture.detectChanges();

    return { hostComponent, hostFixture, textarea };
}

function requireTextarea(host: HTMLElement): HTMLTextAreaElement {
    const textarea = host.querySelector<HTMLTextAreaElement>('.fd-ui-textarea__control');
    if (textarea === null) {
        throw new Error('Expected fd-ui textarea control to exist.');
    }

    return textarea;
}

describe('FdUiTextareaComponent', () => {
    it('derives normalized display text without waiting for an effect', async () => {
        const { component } = await setupTextareaAsync();
        component.value.set(NUMERIC_VALUE);
        expect(component['internalValue']()).toBe('42');

        component.value.set(null);
        expect(component['internalValue']()).toBe('');
    });
});

describe('FdUiTextareaComponent rendering', () => {
    it('floats the label for a persistent empty hint without inserting a value', async () => {
        const { fixture, textarea, el } = await setupTextareaAsync();
        fixture.componentRef.setInput('label', 'Message');
        fixture.componentRef.setInput('placeholder', 'Ask about dinner');
        fixture.detectChanges();
        expect(textarea().placeholder).toBe('');
        fixture.componentRef.setInput('persistentPlaceholder', true);
        fixture.detectChanges();
        expect(textarea().placeholder).toBe('Ask about dinner');
        expect(textarea().value).toBe('');
        expect(el.querySelector('.fd-ui-textarea--floating label')).toBeInstanceOf(HTMLLabelElement);
        fixture.componentRef.setInput('value', 'My question');
        fixture.detectChanges();
        expect(textarea().placeholder).toBe('');
    });

    it('associates a static-id label with the native textarea rather than the component host', async () => {
        await TestBed.configureTestingModule({ imports: [LabeledTextareaHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(LabeledTextareaHostComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const label = host.querySelector<HTMLLabelElement>('label');
        const textarea = requireTextarea(host);

        expect(textarea.id).toBe('notes-field');
        expect(host.querySelectorAll('#notes-field')).toHaveLength(1);
        expect(label?.control).toBe(textarea);
    });

    it('should render label when provided', async () => {
        const { el, fixture } = await setupTextareaAsync();
        fixture.componentRef.setInput('label', 'Description');
        fixture.detectChanges();

        const label = el.querySelector('.fd-ui-textarea__label-text');
        expect(label).toBeTruthy();
        expect(label?.textContent).toBe('Description');
    });

    it('should show required asterisk', async () => {
        const { el, fixture } = await setupTextareaAsync();
        fixture.componentRef.setInput('label', 'Notes');
        fixture.componentRef.setInput('required', true);
        fixture.detectChanges();

        const asterisk = el.querySelector('.fd-ui-textarea__required');
        expect(asterisk).toBeTruthy();
        expect(asterisk?.textContent).toBe('*');
    });

    it('should display error message', async () => {
        const { el, fixture } = await setupTextareaAsync();
        fixture.componentRef.setInput('error', 'Too short');
        fixture.detectChanges();

        const wrapper = el.querySelector('.fd-ui-textarea');
        const errorEl = el.querySelector('.fd-ui-textarea__error');
        expect(wrapper?.classList).toContain('fd-ui-textarea--has-error');
        expect(errorEl).toBeTruthy();
        expect(errorEl?.textContent).toBe('Too short');
    });

    it('should not apply error state when error is omitted', async () => {
        const { el } = await setupTextareaAsync();

        const wrapper = el.querySelector('.fd-ui-textarea');
        const errorEl = el.querySelector('.fd-ui-textarea__error');
        expect(wrapper?.classList).not.toContain('fd-ui-textarea--has-error');
        expect(errorEl).toBeNull();
    });

    it('should not apply error state for blank error text', async () => {
        const { el, fixture } = await setupTextareaAsync();
        fixture.componentRef.setInput('error', '   ');
        fixture.detectChanges();

        const wrapper = el.querySelector('.fd-ui-textarea');
        const errorEl = el.querySelector('.fd-ui-textarea__error');
        expect(wrapper?.classList).not.toContain('fd-ui-textarea--has-error');
        expect(errorEl).toBeNull();
    });
});

describe('FdUiTextareaComponent signal form control', () => {
    it('should write value from model (string)', async () => {
        const { component, fixture, textarea } = await setupTextareaAsync();
        component.value.set('hello');
        fixture.detectChanges();

        expect(textarea().value).toBe('hello');
    });

    it('should write null value as empty string', async () => {
        const { component, fixture, textarea } = await setupTextareaAsync();
        component.value.set(null);
        fixture.detectChanges();

        expect(textarea().value).toBe('');
    });

    it('should write numeric value as string', async () => {
        const { component, fixture, textarea } = await setupTextareaAsync();
        component.value.set(NUMERIC_VALUE);
        fixture.detectChanges();

        expect(textarea().value).toBe(String(NUMERIC_VALUE));
    });

    it('should update value on input', async () => {
        const { component, textarea } = await setupTextareaAsync();

        const textareaEl = textarea();
        textareaEl.value = 'new text';
        textareaEl.dispatchEvent(new Event('input'));

        expect(component.value()).toBe('new text');
    });

    it('should mark touched on blur', async () => {
        const { component, textarea } = await setupTextareaAsync();

        textarea().dispatchEvent(new Event('blur'));

        expect(component.touched()).toBe(true);
    });

    it('keeps the existing value and ignores input events while disabled', async () => {
        const { component, fixture, textarea } = await setupTextareaAsync();
        fixture.componentRef.setInput('value', 'original');
        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();
        const changed = vi.fn();
        component.value.subscribe(changed);
        const field = textarea();
        expect(field.disabled).toBe(true);
        field.value = 'blocked';
        field.dispatchEvent(new Event('input'));

        expect(component.value()).toBe('original');
        expect(changed).not.toHaveBeenCalled();
    });
});

describe('FdUiTextareaComponent floating label', () => {
    it('should float label when focused', async () => {
        const { el, fixture, textarea } = await setupTextareaAsync();
        fixture.componentRef.setInput('label', 'Bio');
        fixture.detectChanges();

        textarea().dispatchEvent(new Event('focus'));
        fixture.detectChanges();

        const wrapper = el.querySelector('.fd-ui-textarea');
        expect(wrapper?.classList).toContain('fd-ui-textarea--floating');
    });

    it('should float label when has value', async () => {
        const { component, el, fixture } = await setupTextareaAsync();
        fixture.componentRef.setInput('label', 'Bio');
        component.value.set('content');
        fixture.detectChanges();

        const wrapper = el.querySelector('.fd-ui-textarea');
        expect(wrapper?.classList).toContain('fd-ui-textarea--floating');
    });
});

describe('FdUiTextareaComponent attributes', () => {
    it('should set rows attribute', async () => {
        const { fixture, textarea } = await setupTextareaAsync();
        fixture.componentRef.setInput('rows', TEXTAREA_ROWS);
        fixture.detectChanges();

        expect(textarea().getAttribute('rows')).toBe(String(TEXTAREA_ROWS));
    });

    it('should apply size class', async () => {
        const { el, fixture } = await setupTextareaAsync();
        fixture.componentRef.setInput('size', 'sm');
        fixture.detectChanges();

        const wrapper = el.querySelector('.fd-ui-textarea');
        expect(wrapper?.classList).toContain('fd-ui-textarea--size-sm');
    });
});

describe('FdUiTextareaComponent with TestHost', () => {
    it('should write value from Signal Form field', async () => {
        const { hostComponent, hostFixture, textarea } = await setupTextareaHostAsync();
        hostComponent['formModel'].update(value => ({
            ...value,
            value: 'form value',
        }));
        hostFixture.detectChanges();

        expect(textarea().value).toBe('form value');
    });

    it('should propagate input value to Signal Form field', async () => {
        const { hostComponent, hostFixture, textarea } = await setupTextareaHostAsync();
        const textareaEl = textarea();
        textareaEl.value = 'typed';
        textareaEl.dispatchEvent(new Event('input'));
        hostFixture.detectChanges();

        expect(hostComponent['formModel']().value).toBe('typed');
    });

    it('should mark control as touched on blur', async () => {
        const { hostFixture, textarea } = await setupTextareaHostAsync();
        const component = hostFixture.debugElement.query(By.directive(FdUiTextareaComponent)).componentInstance as FdUiTextareaComponent;
        expect(component.touched()).toBe(false);

        textarea().dispatchEvent(new Event('blur'));
        hostFixture.detectChanges();

        expect(component.touched()).toBe(true);
    });

    it('should disable textarea when Signal Form field is disabled', async () => {
        const { hostComponent, hostFixture, textarea } = await setupTextareaHostAsync();
        hostComponent['formModel'].update(value => ({
            ...value,
            isDisabled: true,
        }));
        hostFixture.detectChanges();

        expect(textarea().disabled).toBe(true);
    });
});

describe('FdUiTextareaComponent focus contract', () => {
    it('focuses its textarea through the field frame and programmatic contract only while enabled', async () => {
        const { component, el, fixture, textarea } = await setupTextareaAsync();
        const control = textarea();
        const frame = el.querySelector<HTMLElement>('.fd-ui-textarea__control-wrap');
        if (frame === null) {
            throw new Error('Expected the textarea control frame.');
        }
        frame.click();
        expect(document.activeElement).toBe(control);
        control.blur();
        component.focus();
        expect(document.activeElement).toBe(control);
        control.blur();

        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();
        const nativeFocus = vi.spyOn(control, 'focus');
        frame.click();
        component.focus();
        expect(document.activeElement).not.toBe(control);
        expect(nativeFocus).not.toHaveBeenCalled();
    });
});

import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { AuthCodeInputComponent } from './auth-code-input';

type CodeInputContext = {
    fixture: ComponentFixture<AuthCodeInputComponent>;
    control: HTMLInputElement;
    host: HTMLElement;
};

function setup(): CodeInputContext {
    TestBed.configureTestingModule({ imports: [AuthCodeInputComponent], providers: [provideTranslateTesting()] });
    const fixture = TestBed.createComponent(AuthCodeInputComponent);
    fixture.componentRef.setInput('label', 'Six-digit code');
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const control = host.querySelector('#auth-email-code');
    if (!(control instanceof HTMLInputElement)) {
        throw new Error('Expected a native code field');
    }
    return { fixture, control, host };
}

function paste(control: HTMLInputElement, text: string): void {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } });
    control.dispatchEvent(event);
}

describe('AuthCodeInputComponent', () => {
    it('keeps one labelled, focusable field and six decorative digits for keyboard input and autofill', () => {
        const { fixture, host, control } = setup();
        fixture.componentInstance.focus();
        expect(document.activeElement).toBe(control);
        expect(host.querySelectorAll('input')).toHaveLength(1);
        expect(control.labels?.[0]?.textContent).toBe('Six-digit code');
        expect(control.autocomplete).toBe('one-time-code');
        expect(control.inputMode).toBe('numeric');
        expect(control.maxLength).toBe('012345'.length);
        control.value = '012 3';
        control.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(fixture.componentInstance.value()).toBe('0123');
        expect(control.selectionStart).toBe(control.value.length);
        const cells = host.querySelectorAll('.auth-code__digit[aria-hidden="true"]');
        expect(Array.from(cells, cell => cell.textContent)).toEqual(['0', '1', '2', '3', '', '']);
        expect(host.querySelector('.auth-code__digit--active')).toBe(cells.item(control.value.length));
        control.blur();
        expect(fixture.componentInstance.touched()).toBe(true);
    });

    it('replaces partial input with the full pasted code and ignores unrelated text', () => {
        const { fixture, control } = setup();
        const edited = vi.fn();
        fixture.componentInstance.edited.subscribe(edited);
        paste(control, '67');
        expect(control.value).toBe('67');
        paste(control, ' 00-12 34 ');
        expect(control.value).toBe('001234');
        expect(control.selectionStart).toBe(control.value.length);
        paste(control, '1234567');
        paste(control, '12xx34');
        expect(edited).toHaveBeenCalledTimes(2);
        expect(fixture.componentInstance.value()).toBe('001234');
    });

    it('blocks paste while disabled and associates a verification error with the input', () => {
        const { fixture, control, host } = setup();
        fixture.componentRef.setInput('disabled', true);
        fixture.componentRef.setInput('error', 'Code expired');
        fixture.detectChanges();
        expect(control.disabled).toBe(true);
        paste(control, '123456');
        expect(fixture.componentInstance.value()).toBe('');
        expect(control.getAttribute('aria-invalid')).toBe('true');
        expect(control.getAttribute('aria-describedby')).toBe('auth-email-code-error');
        expect(host.querySelector('#auth-email-code-error [role="alert"]')?.textContent).toBe('Code expired');
    });

    it('ignores overflowing partial pastes and duplicate input events after a complete paste', () => {
        const { fixture, control } = setup();
        const edited = vi.fn();
        fixture.componentInstance.edited.subscribe(edited);
        paste(control, '0012');
        paste(control, '345');
        expect(control.value).toBe('0012');
        paste(control, '34');
        control.dispatchEvent(new Event('input'));
        expect(control.value).toBe('001234');
        expect(edited).toHaveBeenCalledTimes(2);
    });
});

describe('AuthCodeInputComponent selection', () => {
    it('lets a click select and replace just one digit', () => {
        const { fixture, control, host } = setup();
        paste(control, '123456');
        vi.spyOn(control, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 20, width: 300, height: 50 }));
        control.dispatchEvent(new MouseEvent('click', { detail: 1, clientX: 145 }));
        fixture.detectChanges();
        expect(host.querySelector('.auth-code__digit--selected')?.textContent).toBe('3');
        paste(control, '0');
        expect(control.value).toBe('120456');
        expect(control.selectionStart).toBe('120'.length);
    });

    it('preserves a browser-selected range on a double click', () => {
        const { control } = setup();
        paste(control, '123456');
        control.select();
        control.dispatchEvent(new MouseEvent('click', { detail: 2 }));
        expect(control.selectionStart).toBe(0);
        expect(control.selectionEnd).toBe(control.value.length);
        paste(control, '08');
        expect(control.value).toBe('08');
    });

    it('sanitizes input and inserts a partial paste at the start when selection offsets are unavailable', () => {
        const { control, fixture, host } = setup();
        vi.spyOn(control, 'selectionStart', 'get').mockReturnValue(null);
        vi.spyOn(control, 'selectionEnd', 'get').mockReturnValue(null);
        control.value = '2-3';
        control.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(control.value).toBe('23');
        expect(host.querySelector('.auth-code__digit--active')?.textContent).toBe('2');
        paste(control, '01');
        expect(control.value).toBe('0123');
        expect(fixture.componentInstance.value()).toBe('0123');
    });
});

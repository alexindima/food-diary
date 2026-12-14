import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../src/testing/required-item';
import { provideTranslateTesting } from '../../../../../src/testing/translate-testing.module';
import { FdUiInlineAlertComponent } from './fd-ui-inline-alert';

describe('FdUiInlineAlert actions', () => {
    it('names the dismiss action even without a translation provider', () => {
        TestBed.configureTestingModule({ imports: [FdUiInlineAlertComponent] });
        const fixture = TestBed.createComponent(FdUiInlineAlertComponent);
        fixture.componentRef.setInput('dismissible', true);
        fixture.detectChanges();
        const button = requiredItem((fixture.nativeElement as HTMLElement).querySelectorAll('button'), 0);
        expect(button.getAttribute('aria-label')).toBe('Close notification');
    });

    it('names the dismiss button and emits a dismissal', () => {
        TestBed.configureTestingModule({ imports: [FdUiInlineAlertComponent], providers: [provideTranslateTesting()] });
        const fixture = TestBed.createComponent(FdUiInlineAlertComponent);
        const dismiss = vi.fn();
        fixture.componentInstance.dismiss.subscribe(dismiss);
        fixture.componentRef.setInput('dismissible', true);
        fixture.detectChanges();

        const button = requiredItem((fixture.nativeElement as HTMLElement).querySelectorAll('button'), 0);
        expect(button.getAttribute('aria-label')).toBe('COMMON.CLOSE_NOTIFICATION');
        button.click();
        expect(dismiss).toHaveBeenCalledOnce();
    });

    it('preserves two named native buttons and routes each click to its own output', () => {
        TestBed.configureTestingModule({ imports: [FdUiInlineAlertComponent] });
        const fixture = TestBed.createComponent(FdUiInlineAlertComponent);
        fixture.componentRef.setInput('severity', 'warning');
        fixture.componentRef.setInput('primaryActionLabel', 'Snooze');
        fixture.componentRef.setInput('secondaryActionLabel', 'Dismiss');
        fixture.detectChanges();
        const primary = vi.fn();
        const secondary = vi.fn();
        fixture.componentInstance.primaryAction.subscribe(primary);
        fixture.componentInstance.secondaryAction.subscribe(secondary);
        const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button');
        expect(buttons).toHaveLength(2);
        expect(requiredItem(buttons, 0).type).toBe('button');
        expect(requiredItem(buttons, 0).textContent).toContain('Snooze');
        expect(requiredItem(buttons, 1).textContent).toContain('Dismiss');
        requiredItem(buttons, 0).focus();
        expect(document.activeElement).toBe(buttons[0]);
        requiredItem(buttons, 0).click();
        expect(primary).toHaveBeenCalledOnce();
        expect(secondary).not.toHaveBeenCalled();
        requiredItem(buttons, 1).click();
        expect(secondary).toHaveBeenCalledOnce();
    });

    it('removes a hidden action while keeping the remaining button named and focusable', () => {
        TestBed.configureTestingModule({ imports: [FdUiInlineAlertComponent] });
        const fixture = TestBed.createComponent(FdUiInlineAlertComponent);
        fixture.componentRef.setInput('primaryActionLabel', 'Retry');
        fixture.componentRef.setInput('secondaryActionLabel', 'Dismiss');
        fixture.detectChanges();
        fixture.componentRef.setInput('primaryActionLabel', null);
        fixture.detectChanges();
        const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button');
        expect(buttons).toHaveLength(1);
        expect(requiredItem(buttons, 0).textContent).toContain('Dismiss');
        requiredItem(buttons, 0).focus();
        expect(document.activeElement).toBe(buttons[0]);
    });
});

describe('FdUiInlineAlert severity', () => {
    it.each([
        { severity: 'success', icon: 'task_alt' },
        { severity: 'danger', icon: 'error' },
    ])('renders the $severity message with its decorative icon', ({ severity, icon }) => {
        const fixture = TestBed.createComponent(FdUiInlineAlertComponent);
        fixture.componentRef.setInput('severity', severity);
        fixture.componentRef.setInput('message', 'Sync finished');
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.classList.contains(`fd-ui-inline-alert--${severity}`)).toBe(true);
        expect(host.querySelector('.fd-ui-inline-alert__icon[aria-hidden="true"]')?.textContent.trim()).toBe(icon);
        expect(host.querySelector('.fd-ui-inline-alert__message')?.textContent).toBe('Sync finished');
    });
});

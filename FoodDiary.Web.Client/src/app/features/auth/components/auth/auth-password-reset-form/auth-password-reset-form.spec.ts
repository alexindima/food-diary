import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { form } from '@angular/forms/signals';
import { assert, describe, expect, it, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../../../testing/async-testing';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { createEmptyPasswordResetFieldErrors, createPasswordResetFormModel } from '../auth-lib/auth-form.factory';
import { AuthPasswordResetFormComponent } from './auth-password-reset-form';

type AuthPasswordResetFormTestContext = {
    component: AuthPasswordResetFormComponent;
    fixture: ComponentFixture<AuthPasswordResetFormComponent>;
};

function createComponent(submitPasswordResetFormAsync?: () => Promise<void>): AuthPasswordResetFormTestContext {
    TestBed.configureTestingModule({
        imports: [AuthPasswordResetFormComponent],
        providers: [provideTranslateTesting()],
    });

    const fixture = TestBed.createComponent(AuthPasswordResetFormComponent);
    const model = signal(createPasswordResetFormModel());
    fixture.componentRef.setInput(
        'form',
        TestBed.runInInjectionContext(() => {
            if (submitPasswordResetFormAsync === undefined) {
                return form(model);
            }

            return form(model, () => {}, {
                submission: {
                    action: submitPasswordResetFormAsync,
                },
            });
        }),
    );
    fixture.componentRef.setInput('errors', createEmptyPasswordResetFieldErrors());
    fixture.componentRef.setInput('globalError', null);
    fixture.componentRef.setInput('isPasswordResetting', false);
    fixture.componentRef.setInput('passwordResetSent', false);
    fixture.componentRef.setInput('passwordResetCooldownSeconds', 0);
    fixture.detectChanges();

    return { component: fixture.componentInstance, fixture };
}

describe('AuthPasswordResetFormComponent', () => {
    it('locks the address during a request and lets the user edit it without resetting the cooldown', () => {
        const { component, fixture } = createComponent();
        const host = fixture.nativeElement as HTMLElement;
        const address = 'reader@example.test';
        component.form().email().value.set(address);
        fixture.componentRef.setInput('isPasswordResetting', true);
        fixture.detectChanges();
        expect(host.querySelector<HTMLInputElement>('input[type="email"]')?.readOnly).toBe(true);

        fixture.componentRef.setInput('isPasswordResetting', false);
        fixture.componentRef.setInput('passwordResetSent', true);
        fixture.componentRef.setInput('passwordResetCooldownSeconds', 1);
        fixture.detectChanges();
        expect(host.querySelector('input')).toBeNull();
        expect(host.querySelector('fd-auth-address')?.textContent).toContain(address);
        expect(host.querySelector('[role="status"]')?.textContent).toContain('AUTH.RESET.SENT');
        expect(host.textContent).not.toContain('AUTH.RESET.SIGN_IN_CODE');

        component.passwordResetEdit.subscribe(() => {
            fixture.componentRef.setInput('passwordResetSent', false);
        });
        const edit = host.querySelector<HTMLButtonElement>('fd-auth-address button');
        assert.isNotNull(edit);
        edit.click();
        fixture.detectChanges();

        expect(host.querySelector<HTMLInputElement>('input[type="email"]')?.value).toBe(address);
        expect(host.textContent).not.toContain('AUTH.RESET.SENT');
        expect(host.querySelector('[role="timer"]')).not.toBeNull();
        expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
        fixture.componentRef.setInput('passwordResetCooldownSeconds', 0);
        fixture.detectChanges();
        expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
    });

    it('offers code sign-in for the same address when enabled after a reset request', () => {
        const { component, fixture } = createComponent();
        const host = fixture.nativeElement as HTMLElement;
        const code = vi.fn();
        component.passwordResetCode.subscribe(code);
        component.form().email().value.set('reader@example.test');
        fixture.componentRef.setInput('emailCodeEnabled', true);
        fixture.detectChanges();
        expect(host.textContent).not.toContain('AUTH.RESET.SIGN_IN_CODE');
        fixture.componentRef.setInput('passwordResetSent', true);
        fixture.detectChanges();
        expect(host.querySelector('button[type="submit"]')?.textContent).toContain('AUTH.RESET.REQUEST_NEW_LINK');
        const signIn = [...host.querySelectorAll('button')].find(button => button.textContent.includes('AUTH.RESET.SIGN_IN_CODE'));
        assert.isDefined(signIn);
        signIn.click();
        expect(code).toHaveBeenCalledExactlyOnceWith('reader@example.test');
    });

    it('should emit password reset close', () => {
        const { component } = createComponent();
        const closeSpy = vi.fn();
        component['passwordResetClose'].subscribe(closeSpy);

        component['passwordResetClose'].emit();

        expect(closeSpy).toHaveBeenCalledOnce();
    });

    it('should cancel native submit and delegate to FormRoot submission', async () => {
        const submitPasswordResetFormAsync = vi.fn(async (): Promise<void> => {
            await waitForAsyncTasksAsync();
        });
        const { fixture } = createComponent(submitPasswordResetFormAsync);
        const formElement = (fixture.nativeElement as HTMLElement).querySelector('form');
        const submitEvent = new Event('submit', { bubbles: true, cancelable: true });

        const wasNotCancelled = formElement?.dispatchEvent(submitEvent);
        await fixture.whenStable();

        expect(formElement).not.toBeNull();
        expect(wasNotCancelled).toBe(false);
        expect(submitEvent.defaultPrevented).toBe(true);
        expect(submitPasswordResetFormAsync).toHaveBeenCalledOnce();
    });
});

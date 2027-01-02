import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { BrowserWindowService } from '../../../../../shared/platform/browser-window.service';
import { AuthFlowFacade } from '../auth-lib/auth-flow.facade';
import { AuthEmailCodeFormComponent } from './auth-email-code-form';

const address = 'reader@example.test';
const lifetimeMs = 600_000;

type PendingRequest = {
    fixture: ComponentFixture<AuthEmailCodeFormComponent>;
    host: HTMLElement;
    request: Mock<AuthFlowFacade['requestEmailLoginCode']>;
    response: Subject<'success'>;
};

function startRequest(): PendingRequest {
    const response = new Subject<'success'>();
    const request = vi.fn<AuthFlowFacade['requestEmailLoginCode']>().mockReturnValue(response);
    TestBed.configureTestingModule({
        imports: [AuthEmailCodeFormComponent],
        providers: [provideTranslateTesting(), { provide: AuthFlowFacade, useValue: { requestEmailLoginCode: request } }],
    });
    const fixture = TestBed.createComponent(AuthEmailCodeFormComponent);
    fixture.componentRef.setInput('active', true);
    fixture.componentRef.setInput('passkeysEnabled', false);
    fixture.componentRef.setInput('linkRequired', false);
    fixture.componentRef.setInput('submitting', signal(false));
    fixture.componentRef.setInput('globalError', null);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const field = host.querySelector('input[type=email]');
    if (!(field instanceof HTMLInputElement) || field.form === null) {
        throw new Error('Expected the email form');
    }
    field.value = address;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    field.form.requestSubmit();
    expect(request).toHaveBeenCalledExactlyOnceWith(address);
    return { fixture, host, response, request };
}

describe('AuthEmailCodeFormComponent', () => {
    it('verifies a completed edit once and ignores implicit submits, duplicate events and a resumed view', async () => {
        const { fixture, host, response } = startRequest();
        const verify = vi.fn();
        fixture.componentInstance.verify.subscribe(verify);
        response.next('success');
        await fixture.whenStable();
        fixture.detectChanges();
        const field = host.querySelector('#auth-email-code');
        if (!(field instanceof HTMLInputElement) || field.form === null) {
            throw new Error('Expected the code form');
        }
        field.value = '00123';
        field.dispatchEvent(new Event('input'));
        expect(verify).not.toHaveBeenCalled();
        field.value = '001234';
        field.dispatchEvent(new Event('input'));
        expect(verify).toHaveBeenCalledExactlyOnceWith({ email: address, code: '001234', rememberMe: true });
        field.dispatchEvent(new Event('input'));
        field.form.requestSubmit();
        fixture.componentRef.setInput('active', false);
        fixture.detectChanges();
        fixture.componentInstance['verifyCode']();
        fixture.componentRef.setInput('active', true);
        await fixture.whenStable();
        expect(verify).toHaveBeenCalledOnce();
    });
});

describe('Email challenge navigation', () => {
    it('switches the password action from an inline link to an outlined button after sending the code', async () => {
        const { fixture, host, response } = startRequest();
        const selector = '[data-testid="password-entry"] button';
        const button = host.querySelector(selector);
        if (!(button instanceof HTMLButtonElement)) {
            throw new Error('Expected the password action');
        }
        expect(button.classList.contains('fd-ui-button--appearance-inline-action')).toBe(true);
        expect(button.classList.contains('fd-ui-button--text')).toBe(true);
        response.next('success');
        await fixture.whenStable();
        fixture.detectChanges();

        expect(host.querySelector(selector)).toBe(button);
        expect(button.classList.contains('fd-ui-button--appearance-inline-action')).toBe(false);
        expect(button.classList.contains('fd-ui-button--outline')).toBe(true);
        expect(button.disabled).toBe(false);
    });

    it('keeps the requested address when navigation arrives before the busy state is rendered', async () => {
        const { fixture, host, response, request } = startRequest();
        const password = vi.fn();
        const component = fixture.componentInstance;
        component.password.subscribe(password);
        const button = host.querySelector('[data-testid="password-entry"] button');
        if (!(button instanceof HTMLButtonElement)) {
            throw new Error('Expected the password action');
        }
        expect(button.disabled).toBe(false);
        button.click();
        component.editAddress('edited@example.test');
        component.continueWithEmail('other@example.test');
        expect(password).not.toHaveBeenCalled();
        response.next('success');
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.querySelector('fd-auth-address')?.textContent).toContain(address);
        expect(host.querySelector('#auth-email-code')).toBeInstanceOf(HTMLInputElement);
        expect(request).toHaveBeenCalledOnce();
    });

    it('rejects a queued resend event during the cooldown without erasing the entered digits', async () => {
        const { fixture, host, response, request } = startRequest();
        response.next('success');
        await fixture.whenStable();
        fixture.detectChanges();
        const field = host.querySelector('#auth-email-code');
        const resend = [...host.querySelectorAll('button')].find(button => button.textContent.includes('AUTH.EMAIL_CODE.WAIT'));
        if (resend === undefined || !(field instanceof HTMLInputElement)) {
            throw new Error('Expected the code field and resend countdown');
        }
        field.value = '001';
        field.dispatchEvent(new Event('input', { bubbles: true }));
        expect(resend.disabled).toBe(true);
        resend.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();
        expect(request).toHaveBeenCalledOnce();
        expect(field.value).toBe('001');
    });
});

describe('Hidden email challenge expiry', () => {
    it('expires a hidden challenge without disturbing the new address or restoring a late retry', async () => {
        const { fixture, host, response, request } = startRequest();
        response.next('success');
        await fixture.whenStable();
        const component = fixture.componentInstance;
        component.editAddress('other@example.test');
        fixture.detectChanges();
        const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + lifetimeMs);
        try {
            component.verificationFailed(true);
        } finally {
            clock.mockRestore();
        }
        fixture.detectChanges();
        expect(host.querySelector<HTMLInputElement>('input[type=email]')?.value).toBe('other@example.test');
        expect(host.querySelector('#auth-email-code, [role=alert], [data-testid="email-code-retry"]')).toBeNull();
        component.editAddress(address);
        expect(component.resume()).toBe(false);
        expect(request).toHaveBeenCalledOnce();
    });
});

describe('Active email challenge expiry', () => {
    it('offers a new code for the same address on resume, dropping the previous digits and retry state', async () => {
        const { fixture, host, response, request } = startRequest();
        const browser = TestBed.inject(BrowserWindowService);
        const timeout = vi.spyOn(browser, 'setTimeout');
        response.next('success');
        await fixture.whenStable();
        fixture.detectChanges();
        const originalExpiry = timeout.mock.calls.find(([, ms]) => ms === lifetimeMs)?.[0];
        timeout.mockRestore();
        expect(originalExpiry).toBeTypeOf('function');
        const field = host.querySelector('#auth-email-code');
        if (!(field instanceof HTMLInputElement)) {
            throw new Error('Expected an active challenge');
        }
        field.value = '001234';
        field.dispatchEvent(new Event('input'));
        fixture.componentInstance.verificationFailed(true);
        fixture.detectChanges();
        expect(host.querySelector('[data-testid="email-code-retry"] button')).toBeInstanceOf(HTMLButtonElement);

        const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + lifetimeMs);
        document.dispatchEvent(new Event('visibilitychange'));
        now.mockRestore();
        fixture.detectChanges();
        expect(fixture.componentInstance.resume()).toBe(false);
        expect(host.querySelector('#auth-email-code')).toBeNull();
        expect(host.querySelector('[role=alert]')?.textContent).toContain('AUTH.EMAIL_CODE.EXPIRED');
        const email = host.querySelector('input[type=email]');
        if (!(email instanceof HTMLInputElement) || email.form === null) {
            throw new Error('Expected a prefilled email form');
        }
        expect(email.value).toBe(address);
        expect(request).toHaveBeenCalledOnce();
        request.mockReturnValueOnce(of('success'));
        email.form.requestSubmit();
        await fixture.whenStable();
        originalExpiry?.();
        fixture.detectChanges();
        expect(request).toHaveBeenCalledTimes(2);
        expect(request).toHaveBeenLastCalledWith(address);
        expect(host.querySelector('[role=alert]')).toBeNull();
        expect(host.querySelector('[data-testid="email-code-retry"]')).toBeNull();
        const fresh = host.querySelector('#auth-email-code');
        if (!(fresh instanceof HTMLInputElement)) {
            throw new Error('Expected a fresh challenge');
        }
        expect(fresh.value).toBe('');
    });

    it('rejects an expired edit even before the suspended timer or visibility event runs', async () => {
        const { fixture, host, response, request } = startRequest();
        const verify = vi.fn();
        fixture.componentInstance.verify.subscribe(verify);
        response.next('success');
        await fixture.whenStable();
        fixture.detectChanges();
        const field = host.querySelector('#auth-email-code');
        if (!(field instanceof HTMLInputElement)) {
            throw new Error('Expected a code field');
        }
        const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + lifetimeMs);
        field.value = '123456';
        field.dispatchEvent(new Event('input'));
        now.mockRestore();
        fixture.detectChanges();
        expect(verify).not.toHaveBeenCalled();
        expect(request).toHaveBeenCalledOnce();
        expect(host.textContent).toContain('AUTH.EMAIL_CODE.EXPIRED');
    });
});

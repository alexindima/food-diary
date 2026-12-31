import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { NavigationService } from '../../../../services/navigation.service';
import { EmailVerificationCooldownService } from '../../../../shared/auth/email-verification-cooldown.service';
import { UserFacade } from '../../../../shared/lib/user.facade';
import { BrowserStorageService } from '../../../../shared/platform/browser-storage.service';
import { EmailVerificationRealtimeService } from '../../lib/email-verification-realtime.service';
import { EmailVerificationPendingComponent } from './email-verification-pending';

const RESEND_PAUSE_SECONDS = 60;
const RESEND_PAUSE_MILLISECONDS = 60_000;

let userServiceMock: { getInfo: ReturnType<typeof vi.fn> };
let authServiceMock: {
    isAuthenticated: ReturnType<typeof vi.fn>;
    getUserId: ReturnType<typeof vi.fn>;
    resendEmailVerification: ReturnType<typeof vi.fn>;
    setEmailConfirmed: ReturnType<typeof vi.fn>;
};
let navigationServiceMock: {
    navigateToAuthAsync: ReturnType<typeof vi.fn>;
    navigateToReturnUrlAsync: ReturnType<typeof vi.fn>;
};
let realtimeServiceMock: {
    connectAsync: ReturnType<typeof vi.fn>;
    disconnectAsync: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
    TestBed.inject(BrowserStorageService).removeItem('session', 'email-verification-cooldown:user-1');
    userServiceMock = {
        getInfo: vi.fn().mockReturnValue(
            of({
                id: 'user-1',
                email: 'test@example.com',
                isActive: true,
                isEmailConfirmed: false,
            }),
        ),
    };
    authServiceMock = {
        isAuthenticated: vi.fn().mockReturnValue(true),
        getUserId: vi.fn().mockReturnValue('user-1'),
        setEmailConfirmed: vi.fn(),
        resendEmailVerification: vi.fn().mockReturnValue(of(true)),
    };
    navigationServiceMock = {
        navigateToAuthAsync: vi.fn().mockResolvedValue(void 0),
        navigateToReturnUrlAsync: vi.fn().mockResolvedValue(void 0),
    };
    realtimeServiceMock = {
        connectAsync: vi.fn().mockResolvedValue(void 0),
        disconnectAsync: vi.fn().mockResolvedValue(void 0),
    };
});

afterEach(() => vi.useRealTimers());

describe('EmailVerificationPendingComponent resend', () => {
    it('returns signed-out visitors without a destination to login without sending a new message', () => {
        authServiceMock.isAuthenticated.mockReturnValue(false);
        createComponent('true');
        expect(navigationServiceMock.navigateToAuthAsync).toHaveBeenCalledExactlyOnceWith('login', undefined);
        expect(userServiceMock.getInfo).not.toHaveBeenCalled();
        expect(authServiceMock.resendEmailVerification).not.toHaveBeenCalled();
    });

    it.each([
        { autoResend: undefined, resends: 0 },
        { autoResend: 'true', resends: 1 },
        { autoResend: ['false', 'true'], resends: 0 },
        { autoResend: ['true', 'false'], resends: 1 },
    ])('sends $resends verification emails on entry with autoResend=$autoResend', ({ autoResend, resends }) => {
        createComponent(autoResend);

        expect(userServiceMock.getInfo).toHaveBeenCalledOnce();
        expect(authServiceMock.resendEmailVerification).toHaveBeenCalledTimes(resends);
    });

    it('restores the registration pause and rejects clicks until the deadline', () => {
        vi.useFakeTimers();
        const { component, fixture, resend, root } = createComponent('true', true);
        expect(resend.disabled).toBe(true);
        expect(component['resendCooldownSeconds']()).toBe(RESEND_PAUSE_SECONDS);
        resend.click();
        expect(authServiceMock.resendEmailVerification).not.toHaveBeenCalled();
        vi.advanceTimersByTime(RESEND_PAUSE_MILLISECONDS);
        fixture.detectChanges();
        expect(component['resendCooldownSeconds']()).toBe(0);
        expect(resend.disabled).toBe(false);
        resend.click();
        fixture.detectChanges();
        expect(root.querySelector('[role="status"]')?.textContent).toContain('AUTH.VERIFY_PENDING.RESENT');
        expect(authServiceMock.resendEmailVerification).toHaveBeenCalledOnce();
    });

    it('prevents repeated requests while sending', () => {
        const response = new Subject<void>();
        authServiceMock.resendEmailVerification.mockReturnValue(response);
        const { resend, fixture } = createComponent();
        resend.click();
        resend.click();
        fixture.detectChanges();
        expect(resend.disabled).toBe(true);
        expect(resend.getAttribute('aria-busy')).toBe('true');
        expect(authServiceMock.resendEmailVerification).toHaveBeenCalledOnce();
    });

    it('shows a pause for the server cooldown', () => {
        authServiceMock.resendEmailVerification.mockReturnValue(
            throwError(() => ({
                error: { error: 'Validation.Invalid', errors: { EmailVerification: ['Wait before requesting another email'] } },
            })),
        );
        const { component, root, fixture, resend } = createComponent();
        resend.click();
        fixture.detectChanges();
        expect(component['resendCooldownSeconds']()).toBe(RESEND_PAUSE_SECONDS);
        expect(resend.disabled).toBe(true);
        expect(root.querySelector('[role="status"]')).toBeNull();
    });

    it('keeps a recoverable error for network and unrelated validation failures', () => {
        authServiceMock.resendEmailVerification.mockReturnValue(
            throwError(() => ({
                error: { error: 'Validation.Invalid', errors: { UserId: ['Invalid user'] } },
            })),
        );
        const { component, root, fixture, resend } = createComponent();
        resend.click();
        fixture.detectChanges();
        expect(component['resendCooldownSeconds']()).toBe(0);
        expect(resend.disabled).toBe(false);
        expect(root.querySelector('[role="status"]')?.textContent).toContain('AUTH.VERIFY_PENDING.RESEND_ERROR');
    });
});

describe('Email verification pause before profile load', () => {
    it('restores the account deadline before a delayed profile request completes', () => {
        vi.useFakeTimers();
        const profile = new Subject<{ id: string; email: string; isEmailConfirmed: boolean }>();
        userServiceMock.getInfo.mockReturnValue(profile);
        const { component, resend } = createComponent(undefined, true);
        expect(resend.disabled).toBe(true);
        expect(component['email']()).toBeNull();
        expect(component['resendCooldownSeconds']()).toBe(RESEND_PAUSE_SECONDS);
        component['onResendEmail']();
        expect(authServiceMock.resendEmailVerification).not.toHaveBeenCalled();
        profile.next({ id: 'user-1', email: 'test@example.test', isEmailConfirmed: false });
        expect(component['resendCooldownSeconds']()).toBe(RESEND_PAUSE_SECONDS);
    });
});

describe('EmailVerificationPendingComponent navigation', () => {
    it.each([
        { returnUrl: undefined, expected: null },
        { returnUrl: '/meals?view=history#today', expected: '/meals?view=history#today' },
        { returnUrl: 'https://example.invalid', expected: null },
        { returnUrl: ['/meals', '/products'], expected: null },
    ])('resumes only a safe original page when email is already confirmed: $returnUrl', ({ returnUrl, expected }) => {
        userServiceMock.getInfo.mockReturnValue(
            of({
                id: 'user-1',
                email: 'test@example.com',
                isActive: true,
                isEmailConfirmed: true,
            }),
        );

        createComponent('true', false, returnUrl);

        expect(authServiceMock.resendEmailVerification).not.toHaveBeenCalled();
        expect(navigationServiceMock.navigateToReturnUrlAsync).toHaveBeenCalledExactlyOnceWith(expected);
    });
});

function createComponent(
    autoResend?: string | string[],
    justRegistered = false,
    returnUrl?: string | string[],
): {
    component: EmailVerificationPendingComponent;
    fixture: ComponentFixture<EmailVerificationPendingComponent>;
    resend: HTMLButtonElement;
    root: HTMLElement;
} {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [EmailVerificationPendingComponent],
        providers: [
            { provide: UserFacade, useValue: userServiceMock },
            { provide: AuthService, useValue: authServiceMock },
            { provide: NavigationService, useValue: navigationServiceMock },
            { provide: EmailVerificationRealtimeService, useValue: realtimeServiceMock },
            provideTranslateTesting(),
        ],
    });
    if (justRegistered) {
        TestBed.inject(EmailVerificationCooldownService).markSent('user-1');
    }
    const fixture = TestBed.createComponent(EmailVerificationPendingComponent);
    if (returnUrl !== undefined) {
        fixture.componentRef.setInput('returnUrl', returnUrl);
    }
    if (autoResend !== undefined) {
        fixture.componentRef.setInput('autoResend', autoResend);
    }
    fixture.detectChanges();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const resend = [...root.querySelectorAll('button')].find(button => button.textContent.trim() === 'AUTH.VERIFY_PENDING.RESEND');
    if (resend === undefined) {
        throw new Error('Expected a resend button.');
    }
    return { fixture, root, resend, component: fixture.componentInstance };
}

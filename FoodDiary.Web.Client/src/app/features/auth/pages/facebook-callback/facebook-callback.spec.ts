import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { NavigationService } from '../../../../services/navigation.service';
import { FacebookAuthorizationService } from '../../../../shared/auth/facebook-authorization.service';
import { FacebookCallbackComponent } from './facebook-callback';

type Result = Awaited<ReturnType<FacebookAuthorizationService['completeAsync']>>;
type Controls = {
    fixture: ComponentFixture<FacebookCallbackComponent>;
    navigation: {
        navigateToRequiredPasswordChangeAsync: Mock;
        navigateToEmailVerificationPendingAsync: Mock;
        navigateToReturnUrlAsync: Mock;
        navigateToAuthAsync: Mock;
    };
    navigate: Mock;
    host: HTMLElement;
};

function render(
    result: Result | HttpErrorResponse,
    flags: { authenticated?: boolean; password?: boolean; verification?: boolean } = {},
): Controls {
    const completeAsync = vi.fn<FacebookAuthorizationService['completeAsync']>();
    if (result instanceof HttpErrorResponse) {
        completeAsync.mockRejectedValue(result);
    } else {
        completeAsync.mockResolvedValue(result);
    }
    const navigation = {
        navigateToRequiredPasswordChangeAsync: vi.fn(),
        navigateToEmailVerificationPendingAsync: vi.fn(),
        navigateToReturnUrlAsync: vi.fn(),
        navigateToAuthAsync: vi.fn(),
    };
    const auth = {
        isAuthenticated: signal(flags.authenticated === true),
        mustChangePassword: vi.fn().mockReturnValue(flags.password === true),
        requiresEmailVerification: vi.fn().mockReturnValue(flags.verification === true),
    };
    const navigate = vi.fn();
    TestBed.configureTestingModule({
        imports: [FacebookCallbackComponent],
        providers: [
            provideTranslateTesting(),
            { provide: FacebookAuthorizationService, useValue: { completeAsync } },
            { provide: AuthService, useValue: auth },
            { provide: Router, useValue: { navigate } },
            { provide: NavigationService, useValue: navigation },
        ],
    });
    const fixture = TestBed.createComponent(FacebookCallbackComponent);
    fixture.detectChanges();
    return { fixture, navigation, navigate, host: fixture.nativeElement as HTMLElement };
}

function clickRetry(host: HTMLElement): void {
    const button = host.querySelector('fd-ui-button button');
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error('Expected a retry action');
    }
    button.click();
}

describe('Facebook callback navigation', () => {
    const login = { kind: 'login', returnUrl: '/products' } as const;

    it('uses the original path after login', async () => {
        const { navigation } = render(login);
        await vi.waitFor(() => {
            expect(navigation.navigateToReturnUrlAsync).toHaveBeenCalledWith('/products');
        });
    });

    it('prioritizes password changes over verification and the original path', async () => {
        const { navigation } = render(login, { password: true, verification: true });
        await vi.waitFor(() => {
            expect(navigation.navigateToRequiredPasswordChangeAsync).toHaveBeenCalledOnce();
        });
        expect(navigation.navigateToEmailVerificationPendingAsync).not.toHaveBeenCalled();
        expect(navigation.navigateToReturnUrlAsync).not.toHaveBeenCalled();
    });

    it('asks for email verification when required', async () => {
        const { navigation } = render(login, { verification: true });
        await vi.waitFor(() => {
            expect(navigation.navigateToEmailVerificationPendingAsync).toHaveBeenCalledWith({ autoResend: true });
        });
        expect(navigation.navigateToReturnUrlAsync).not.toHaveBeenCalled();
    });

    it('reopens security after an explicit connection', async () => {
        const { navigate } = render({ kind: 'linked' }, { authenticated: true });
        await vi.waitFor(() => {
            expect(navigate).toHaveBeenCalledWith(['/profile'], {
                queryParams: { section: 'security', preview: 'facebook' },
                replaceUrl: true,
            });
        });
    });

    it('does not navigate when the user left the callback', async () => {
        const { fixture, navigation } = render(login);
        const stable = fixture.whenStable();
        fixture.destroy();
        await stable;
        expect(navigation.navigateToReturnUrlAsync).not.toHaveBeenCalled();
    });
});

describe('Facebook callback guidance', () => {
    it.each([
        ['Authentication.FacebookAccountLinkRequired', 'AUTH.FACEBOOK.LINK_REQUIRED'],
        ['Authentication.FacebookEmailRequired', 'AUTH.FACEBOOK.EMAIL_REQUIRED'],
        ['Authentication.FacebookAccountMismatch', 'AUTH.FACEBOOK.MISMATCH'],
        ['Authentication.FacebookAlreadyLinked', 'AUTH.FACEBOOK.ALREADY_LINKED'],
        ['Authentication.AccountDeleted', 'AUTH.LOGIN.ACCOUNT_DELETED'],
        ['private provider error', 'AUTH.FACEBOOK.FAILED'],
        [undefined, 'AUTH.FACEBOOK.FAILED'],
    ] as const)('shows only a safe message for %s', async (error, message) => {
        const { fixture, host, navigation } = render(new HttpErrorResponse({ error: { error, detail: 'private detail' } }));
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.textContent).not.toContain('private');
        expect(host.querySelector('[role="alert"]')?.textContent).toContain(message);
        clickRetry(host);
        if (error === 'Authentication.FacebookAccountLinkRequired') {
            expect(navigation.navigateToAuthAsync).toHaveBeenCalledWith('login', '/profile?section=security&preview=facebook', 'facebook');
        } else {
            expect(navigation.navigateToAuthAsync).toHaveBeenCalledWith('login', undefined, 'facebook');
        }
    });

    it('offers authenticated users a way back to security when they cancel', async () => {
        const { fixture, host, navigate } = render({ kind: 'cancelled' }, { authenticated: true });
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.FACEBOOK.CANCELLED');
        clickRetry(host);
        expect(navigate).toHaveBeenCalledWith(['/profile'], {
            queryParams: { section: 'security', preview: 'facebook' },
            replaceUrl: true,
        });
    });

    it('returns a signed-in user to security without enabling preview for an invalid callback', async () => {
        const { fixture, host, navigate } = render({ kind: 'invalid' }, { authenticated: true });
        await fixture.whenStable();
        fixture.detectChanges();
        clickRetry(host);
        expect(navigate).toHaveBeenCalledWith(['/profile'], { queryParams: { section: 'security' }, replaceUrl: true });
    });

    it('restores the login preview for a retry after a provider failure', async () => {
        const { fixture, host, navigation } = render({ kind: 'failed' });
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.FACEBOOK.FAILED');
        clickRetry(host);
        expect(navigation.navigateToAuthAsync).toHaveBeenCalledWith('login', undefined, 'facebook');
    });

    it('reports an invalid callback without exposing query parameters', async () => {
        const { fixture, host, navigation } = render({ kind: 'invalid' });
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.FACEBOOK.FAILED');
        clickRetry(host);
        expect(navigation.navigateToAuthAsync).toHaveBeenCalledWith('login');
    });
});

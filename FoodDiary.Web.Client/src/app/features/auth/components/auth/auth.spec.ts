import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { type Signal, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { submit } from '@angular/forms/signals';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { environment } from '../../../../../environments/environment';
import { waitForAsyncTasksAsync } from '../../../../../testing/async-testing';
import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AUTH_PASSWORD_RESET_COOLDOWN_SECONDS } from '../../../../config/runtime-ui.tokens';
import { AuthService } from '../../../../services/auth.service';
import { NavigationService } from '../../../../services/navigation.service';
import { FacebookAuthorizationService } from '../../../../shared/auth/facebook-authorization.service';
import { PasskeyBrowserService } from '../../../../shared/auth/passkey-browser.service';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { TelegramAuthFacade } from '../../lib/telegram-auth.facade';
import { AuthComponent } from './auth';
import {
    type AuthEmailRequestResult,
    AuthFlowFacade,
    type AuthLoginResult,
    type AuthRegisterResult,
    type GoogleLoginResult,
} from './auth-lib/auth-flow.facade';
import { AuthGoogleManager } from './auth-lib/auth-google.manager';
import { AuthLoginFormComponent } from './auth-login-form/auth-login-form';

const PASSWORD_CONTRACT_MAX_LENGTH = 256;

type AuthComponentTestContext = {
    authFlowFacadeSpy: {
        login: ReturnType<typeof vi.fn>;
        requestEmailLoginCode: Mock<AuthFlowFacade['requestEmailLoginCode']>;
        loginWithEmailCode: Mock<AuthFlowFacade['loginWithEmailCode']>;
        register: ReturnType<typeof vi.fn>;
        requestPasswordReset: ReturnType<typeof vi.fn>;
        restoreAccount: ReturnType<typeof vi.fn>;
        loginWithGoogle: ReturnType<typeof vi.fn>;
        getPasskeyLoginOptions: ReturnType<typeof vi.fn>;
        loginWithPasskey: ReturnType<typeof vi.fn>;
        linkGoogle: ReturnType<typeof vi.fn>;
    };
    component: AuthComponent;
    fixture: ComponentFixture<AuthComponent>;
    authServiceSpy: {
        mustChangePassword: ReturnType<typeof vi.fn>;
        requiresEmailVerification: ReturnType<typeof vi.fn>;
        isAdmin: ReturnType<typeof vi.fn>;
        getUserId: Mock<AuthService['getUserId']>;
        startAdminSso: Mock<AuthService['startAdminSso']>;
    };
    initializeGoogle: Mock<AuthGoogleManager['initializeAsync']>;
    navigationServiceSpy: {
        navigateToEmailVerificationPendingAsync: ReturnType<typeof vi.fn>;
        navigateToRequiredPasswordChangeAsync: ReturnType<typeof vi.fn>;
        navigateToReturnUrlAsync: ReturnType<typeof vi.fn>;
        navigateToProfileAsync: ReturnType<typeof vi.fn>;
    };
    routerSpy: { navigate: ReturnType<typeof vi.fn> };
    dialogRefSpy: { close: ReturnType<typeof vi.fn> };
};

type AuthFixtureOptions = {
    authenticated?: Signal<boolean>;
    location?: Pick<Location, 'origin' | 'assign'>;
    passkeys?: Partial<PasskeyBrowserService>;
    facebook?: Partial<FacebookAuthorizationService>;
};

function createAuthFlowSpy(): AuthComponentTestContext['authFlowFacadeSpy'] {
    return {
        login: vi.fn(),
        requestEmailLoginCode: vi.fn<AuthFlowFacade['requestEmailLoginCode']>().mockReturnValue(of('success')),
        loginWithEmailCode: vi.fn<AuthFlowFacade['loginWithEmailCode']>().mockReturnValue(of('success')),
        register: vi.fn(),
        requestPasswordReset: vi.fn(),
        restoreAccount: vi.fn(),
        loginWithGoogle: vi.fn(),
        getPasskeyLoginOptions: vi.fn().mockReturnValue(of({ state: 'attempt', optionsJson: '{}' })),
        loginWithPasskey: vi.fn().mockReturnValue(of('success')),
        linkGoogle: vi.fn(),
    };
}

function createComponent(
    mode: 'login' | 'register' = 'login',
    inputs: Record<string, unknown> = {},
    { authenticated = signal(false), location, passkeys, facebook }: AuthFixtureOptions = {},
): AuthComponentTestContext {
    const authFlowFacadeSpy = createAuthFlowSpy();
    const authServiceSpy = {
        isAuthenticated: vi.fn(authenticated),
        isEmailConfirmed: vi.fn().mockReturnValue(true),
        requiresEmailVerification: vi.fn().mockReturnValue(false),
        mustChangePassword: vi.fn().mockReturnValue(false),
        isAdmin: vi.fn().mockReturnValue(false),
        getUserId: vi.fn<AuthService['getUserId']>(),
        startAdminSso: vi.fn<AuthService['startAdminSso']>(),
    };
    const navigationServiceSpy = {
        navigateToEmailVerificationPendingAsync: vi.fn().mockResolvedValue(void 0),
        navigateToRequiredPasswordChangeAsync: vi.fn().mockResolvedValue(void 0),
        navigateToReturnUrlAsync: vi.fn().mockResolvedValue(void 0),
        navigateToProfileAsync: vi.fn().mockResolvedValue(void 0),
    };
    const routerSpy = { navigate: vi.fn().mockResolvedValue(true) };
    const dialogRefSpy = { close: vi.fn() };
    const initializeGoogle = vi.fn<AuthGoogleManager['initializeAsync']>().mockResolvedValue(undefined);
    const googleManagerSpy = {
        ready: vi.fn().mockReturnValue(false),
        initializeAsync: initializeGoogle,
        renderButton: vi.fn(),
    };

    TestBed.configureTestingModule({
        imports: [AuthComponent],
        providers: [
            provideTranslateTesting(),
            { provide: AuthService, useValue: authServiceSpy },
            { provide: AuthFlowFacade, useValue: authFlowFacadeSpy },
            { provide: FacebookAuthorizationService, useValue: facebook ?? { enabled: vi.fn().mockReturnValue(of(false)) } },
            { provide: PasskeyBrowserService, useValue: passkeys ?? { isSupported: (): boolean => false } },
            { provide: NavigationService, useValue: navigationServiceSpy },
            { provide: Router, useValue: routerSpy },
            { provide: FdUiDialogRef, useValue: dialogRefSpy },
            { provide: AUTH_PASSWORD_RESET_COOLDOWN_SECONDS, useValue: 2 },
        ],
    });
    TestBed.overrideProvider(TelegramAuthFacade, {
        useValue: {
            configuration: signal({ loginEnabled: true, registrationEnabled: true, oidcEnabled: true }),
            loadConfigurationAsync: vi.fn().mockResolvedValue(undefined),
        },
    });
    const locationProviders = location === undefined ? [] : [{ provide: DOCUMENT, useValue: { location } }];
    TestBed.overrideComponent(AuthComponent, {
        set: {
            providers: [{ provide: AuthGoogleManager, useValue: googleManagerSpy }, ...locationProviders],
        },
    });

    const translateService = TestBed.inject(TranslateService);
    vi.spyOn(translateService, 'instant').mockImplementation((key: string | string[]) => (Array.isArray(key) ? requiredItem(key, 0) : key));

    const fixture = TestBed.createComponent(AuthComponent);
    fixture.componentRef.setInput('initialMode', mode);
    for (const [name, value] of Object.entries(inputs)) {
        fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();

    return {
        authFlowFacadeSpy,
        authServiceSpy,
        initializeGoogle,
        component: fixture.componentInstance,
        fixture,
        navigationServiceSpy,
        routerSpy,
        dialogRefSpy,
    };
}

beforeEach(() => {
    TestBed.resetTestingModule();
});

function loginInput(element: HTMLElement, type: 'email' | 'password'): HTMLInputElement {
    const input = element.querySelector<HTMLInputElement>(`input[type="${type}"]`);
    if (input === null) {
        throw new Error(`The rendered login ${type} input is missing.`);
    }
    return input;
}

describe('Facebook sign-in', () => {
    it.each(['login', 'register'] as const)('starts the %s flow with the local destination', mode => {
        const start = vi.fn<FacebookAuthorizationService['start']>().mockReturnValue(of(undefined));
        const facebook = { enabled: vi.fn().mockReturnValue(of(true)), start };
        const { fixture, component } = createComponent(mode, { initialReturnUrl: '/products' }, { facebook });
        component['loginModel'].update(model => ({ ...model, rememberMe: true }));
        fixture.detectChanges();
        const button = authButton(fixture.nativeElement as HTMLElement, '[data-testid="facebook-login"] button', '');
        expect(button.getAttribute('aria-label')).toBe('AUTH.FACEBOOK.CONTINUE');
        button.click();
        expect(start).toHaveBeenCalledWith({ rememberMe: mode === 'login', returnUrl: '/products' });
        expect(component['isSubmitting']()).toBe(false);
    });

    it.each([{ confirmationUserId: 'owner' }, { initialAdminReturnUrl: '/admin' }, { inlineSignIn: true }, { hideTelegram: true }])(
        'does not offer an external redirect in %o',
        inputs => {
            const facebook = { enabled: vi.fn().mockReturnValue(of(true)), start: vi.fn() };
            const { fixture, component } = createComponent('login', inputs, { facebook });
            fixture.detectChanges();
            expect((fixture.nativeElement as HTMLElement).querySelector('[data-testid="facebook-login"]')).toBeNull();
            component['startFacebook']();
            expect(facebook.enabled).not.toHaveBeenCalled();
            expect(facebook.start).not.toHaveBeenCalled();
        },
    );

    it('blocks duplicate requests and displays only a translated error on failure', () => {
        const request = new Subject<void>();
        const facebook = { enabled: vi.fn().mockReturnValue(of(true)), start: vi.fn().mockReturnValue(request) };
        const { fixture, component } = createComponent('login', {}, { facebook });
        fixture.detectChanges();
        component['startFacebook']();
        component['startFacebook']();
        expect(facebook.start).toHaveBeenCalledTimes(1);
        request.error(new Error('sensitive provider detail'));
        expect(component['isSubmitting']()).toBe(false);
        expect(component['globalError']()).toBe('AUTH.FACEBOOK.FAILED');
    });
});

describe('AuthComponent tabs', () => {
    it('preserves Mini App launch data when opening Telegram authentication', () => {
        const { fixture, routerSpy, dialogRefSpy } = createComponent();
        const telegram = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('fd-telegram-entry-button button');
        if (telegram === null) {
            throw new Error('Expected the Telegram sign-in button.');
        }
        telegram.click();
        expect(routerSpy.navigate).toHaveBeenCalledWith(['/auth/telegram'], { preserveFragment: true });
        expect(dialogRefSpy.close).toHaveBeenCalledOnce();
    });

    it('resets transient auth state locally when the mode changes', () => {
        const { component, routerSpy } = createComponent();
        component['loginModel'].update(value => ({ ...value, email: 'user@example.com' }));
        component['showPasswordReset'].set(true);
        component['passwordResetSent'].set(true);

        component['changeAuthMode']('register');

        expect(component['authMode']()).toBe('register');
        expect(component['loginModel']().email).toBe('');
        expect(component['showPasswordReset']()).toBe(false);
        expect(component['passwordResetSent']()).toBe(false);
        expect(routerSpy.navigate).not.toHaveBeenCalled();
    });
});

function passkeyButton(host: HTMLElement): HTMLButtonElement {
    const control = host.querySelector('fd-auth-passkey-login button');
    if (!(control instanceof HTMLButtonElement)) {
        throw new Error('Passkey action missing');
    }
    return control;
}

const proof = { state: 'attempt', credentialJson: 'signed' };

function startVerification(): AuthComponentTestContext & { result: Subject<AuthLoginResult> } {
    const result = new Subject<AuthLoginResult>();
    const context = createComponent(
        'login',
        {},
        {
            passkeys: {
                isSupported: () => true,
                supportsAutofillAsync: vi.fn().mockResolvedValue(false),
                signInAsync: vi.fn().mockResolvedValue(proof),
            },
        },
    );
    context.authFlowFacadeSpy.loginWithPasskey.mockReturnValue(result);
    context.fixture.detectChanges();
    passkeyButton(context.fixture.nativeElement as HTMLElement).click();
    return { ...context, result };
}

describe('Passkey sign-in', () => {
    it('interrupts autofill on explicit sign-in and navigates only once without password validation', async () => {
        const pending = new Subject<{ state: string; credentialJson: string }>();
        const signInAsync = vi
            .fn<PasskeyBrowserService['signInAsync']>()
            .mockReturnValueOnce(firstValueFrom(pending))
            .mockResolvedValue(proof);
        const { component, fixture, navigationServiceSpy, authFlowFacadeSpy } = createComponent(
            'login',
            { initialReturnUrl: '/dashboard' },
            {
                passkeys: { isSupported: () => true, supportsAutofillAsync: vi.fn().mockResolvedValue(true), signInAsync },
            },
        );
        component['loginModel'].update(value => ({ ...value, rememberMe: true }));
        fixture.detectChanges();
        await vi.waitFor(() => {
            expect(signInAsync).toHaveBeenCalledOnce();
        });
        const host = fixture.nativeElement as HTMLElement;
        const [, conditional, abort] = requiredItem(signInAsync.mock.calls, 0);
        expect(conditional).toBe(true);
        expect(loginInput(host, 'email').getAttribute('autocomplete')).toBe('username webauthn');
        passkeyButton(host).click();
        expect(abort.aborted).toBe(true);
        await vi.waitFor(() => {
            expect(navigationServiceSpy.navigateToReturnUrlAsync).toHaveBeenCalledWith('/dashboard');
        });
        pending.next({ state: 'stale', credentialJson: 'stale' });
        await fixture.whenStable();
        expect(authFlowFacadeSpy.getPasskeyLoginOptions).toHaveBeenCalledOnce();
        expect(authFlowFacadeSpy.loginWithPasskey).toHaveBeenCalledExactlyOnceWith({
            ...proof,
            rememberMe: true,
            expectedUserId: undefined,
        });
        expect(authFlowFacadeSpy.login).not.toHaveBeenCalled();
    });
});

describe('Passkey verification results', () => {
    it.each([
        ['accountMismatch', 'AUTH.CONFIRM.ACCOUNT_MISMATCH'],
        ['rateLimited', 'FORM_ERRORS.RATE_LIMITED'],
        ['invalidCredentials', 'AUTH.PASSKEY.FAILED'],
    ] as const)('keeps the expected account and offers another attempt after %s', async (result, errorKey) => {
        const expectedUserId = entityId<'user'>('owner');
        const { fixture, authFlowFacadeSpy, navigationServiceSpy } = createComponent(
            'login',
            { confirmationUserId: expectedUserId },
            {
                passkeys: {
                    isSupported: () => true,
                    supportsAutofillAsync: vi.fn().mockResolvedValue(false),
                    signInAsync: vi.fn().mockResolvedValue(proof),
                },
            },
        );
        authFlowFacadeSpy.loginWithPasskey.mockReturnValue(of(result));
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        passkeyButton(host).click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.querySelector('[role="alert"]')?.textContent).toContain(errorKey);
        });
        expect(authFlowFacadeSpy.loginWithPasskey).toHaveBeenCalledExactlyOnceWith({ ...proof, expectedUserId, rememberMe: false });
        expect(passkeyButton(host).disabled).toBe(false);
        expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
    });

    it('ignores a duplicate selection while verification runs and discards errors after switching tabs', async () => {
        const { fixture, result, authFlowFacadeSpy } = startVerification();
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.loginWithPasskey).toHaveBeenCalledOnce();
        });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(passkeyButton(host).disabled).toBe(true);
        const form = fixture.debugElement.query(By.directive(AuthLoginFormComponent)).injector.get(AuthLoginFormComponent);
        form.passkeySelected.emit(proof);
        expect(authFlowFacadeSpy.loginWithPasskey).toHaveBeenCalledOnce();
        authButton(host, 'button[role="tab"]', 'AUTH.REGISTER.TITLE').click();
        fixture.detectChanges();
        result.next('rateLimited');
        result.complete();
        await fixture.whenStable();
        expect(host.querySelector('fd-auth-register-form')).toBeInstanceOf(HTMLElement);
        expect(host.textContent).not.toContain('FORM_ERRORS.RATE_LIMITED');
    });

    it('leaves navigation alone when the sign-in dialog closes before verification returns', async () => {
        const { fixture, result, authFlowFacadeSpy, navigationServiceSpy, dialogRefSpy } = startVerification();
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.loginWithPasskey).toHaveBeenCalledOnce();
        });
        fixture.destroy();
        result.next('success');
        result.complete();
        await waitForAsyncTasksAsync();
        expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
        expect(dialogRefSpy.close).not.toHaveBeenCalled();
    });
});

describe('Passkey prompt availability', () => {
    it('silences a failed autofill attempt and reports one explicit error for a double click', async () => {
        const signInAsync = vi
            .fn<PasskeyBrowserService['signInAsync']>()
            .mockRejectedValue(new DOMException('Unavailable', 'SecurityError'));
        const { fixture, authFlowFacadeSpy } = createComponent(
            'login',
            {},
            { passkeys: { isSupported: () => true, supportsAutofillAsync: vi.fn().mockResolvedValue(true), signInAsync } },
        );
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        await vi.waitFor(() => {
            expect(signInAsync).toHaveBeenCalledOnce();
        });
        fixture.detectChanges();
        expect(host.textContent).not.toContain('AUTH.PASSKEY.FAILED');
        passkeyButton(host).click();
        passkeyButton(host).click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.querySelector('fd-auth-passkey-login [role="status"]')?.textContent).toContain('AUTH.PASSKEY.FAILED');
        });
        expect(signInAsync).toHaveBeenCalledTimes(2);
        expect(authFlowFacadeSpy.loginWithPasskey).not.toHaveBeenCalled();
    });

    it('keeps existing login methods usable when a user cancels the passkey prompt', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent(
            'login',
            {},
            {
                passkeys: {
                    isSupported: () => true,
                    supportsAutofillAsync: vi.fn().mockResolvedValue(false),
                    signInAsync: vi.fn().mockRejectedValue(new DOMException('Cancelled', 'NotAllowedError')),
                },
            },
        );
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        passkeyButton(host).click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.textContent).toContain('AUTH.PASSKEY.CANCELLED');
        });
        expect(authFlowFacadeSpy.loginWithPasskey).not.toHaveBeenCalled();
        expect(authButton(host, 'button[type="submit"]', 'AUTH.LOGIN.LOGIN').disabled).toBe(false);
    });

    it('leaves username autofill alone for admin sign-in', () => {
        const { fixture, authFlowFacadeSpy } = createComponent(
            'login',
            { initialAdminReturnUrl: '/admin' },
            {
                passkeys: { isSupported: () => true },
            },
        );
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(loginInput(host, 'email').getAttribute('autocomplete')).toBe('username');
        expect(host.querySelector('fd-auth-passkey-login')).toBeNull();
        expect(authFlowFacadeSpy.getPasskeyLoginOptions).not.toHaveBeenCalled();
    });
});

describe('AuthComponent rendered login', () => {
    it.each([
        ['invalidCredentials', 'FORM_ERRORS.INVALID_CREDENTIALS'],
        ['rateLimited', 'FORM_ERRORS.RATE_LIMITED'],
        ['accountDeleted', 'AUTH.LOGIN.ACCOUNT_DELETED'],
    ])('keeps a fast %s response visible until credentials are edited', async (result, errorKey) => {
        const { authFlowFacadeSpy, component, fixture } = createComponent('login');
        const element = fixture.nativeElement as HTMLElement;
        component['loginModel'].set({ email: 'user@example.com', password: 'password123', rememberMe: false });
        fixture.detectChanges();
        await fixture.whenStable();
        authFlowFacadeSpy.login.mockReturnValue(of(result));

        await submit(component['loginForm']);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(authFlowFacadeSpy.login).toHaveBeenCalledExactlyOnceWith({
            email: 'user@example.com',
            password: 'password123',
            rememberMe: false,
        });
        expect(element.querySelector('form')?.getAttribute('aria-busy')).toBe('false');
        expect(element.querySelector('[role="alert"]')?.textContent).toContain(errorKey);
        expect(element.textContent.includes('AUTH.LOGIN.RESTORE')).toBe(result === 'accountDeleted');
        expect(component['showRestoreAction']()).toBe(result === 'accountDeleted');

        const emailInput = loginInput(element, 'email');
        emailInput.value = 'edited@example.com';
        emailInput.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();

        expect(element.querySelector('[role="alert"]')).toBeNull();
        expect(component['showRestoreAction']()).toBe(false);
    });

    it.each([
        ['invalidCredentials', 'FORM_ERRORS.INVALID_CREDENTIALS'],
        ['rateLimited', 'FORM_ERRORS.RATE_LIMITED'],
        ['accountDeleted', 'AUTH.LOGIN.ACCOUNT_DELETED'],
    ])('keeps a fast %s error after native autofill without input events', async (result, errorKey) => {
        const { authFlowFacadeSpy, fixture } = createComponent('login');
        const element = fixture.nativeElement as HTMLElement;
        loginInput(element, 'email').value = 'autofilled@example.com';
        loginInput(element, 'password').value = 'autofilled-password123';
        authFlowFacadeSpy.login.mockReturnValue(of(result));

        authButton(element, 'button[type="submit"]', 'AUTH.LOGIN.LOGIN').click();
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.login).toHaveBeenCalledExactlyOnceWith({
                email: 'autofilled@example.com',
                password: 'autofilled-password123',
                rememberMe: false,
            });
        });
        fixture.detectChanges();
        await fixture.whenStable();
        expect(element.querySelector('[role="alert"]')?.textContent).toContain(errorKey);
        loginInput(element, 'email').value = 'edited-autofill@example.com';
        loginInput(element, 'email').dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        expect(element.querySelector('[role="alert"]')).toBeNull();
    });
});

describe('AuthComponent login', () => {
    it('blocks oversized native autofill values before the login API', async () => {
        const { authFlowFacadeSpy, component, fixture } = createComponent('login');
        const element = fixture.nativeElement as HTMLElement;
        loginInput(element, 'email').value = 'user@example.test';
        loginInput(element, 'password').value = 'p'.repeat(PASSWORD_CONTRACT_MAX_LENGTH + 1);

        await submit(component['loginForm']);

        expect(component['loginForm'].password().getError('maxLength')).toBeDefined();
        expect(authFlowFacadeSpy.login).not.toHaveBeenCalled();
    });

    it('explains a failed account restoration and keeps the form available for retry', async () => {
        const { fixture, authFlowFacadeSpy, dialogRefSpy, host } = await createDeletedAccountPromptAsync();
        authFlowFacadeSpy.restoreAccount.mockReturnValue(of(false));
        const email = loginInput(host, 'email');
        const password = loginInput(host, 'password');
        const credentials = { email: email.value, password: password.value, rememberMe: false };
        const restore = authButton(host, 'button', 'AUTH.LOGIN.RESTORE');

        restore.click();
        fixture.detectChanges();

        expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.LOGIN.RESTORE_ERROR');
        expect(restore.isConnected).toBe(true);
        expect(restore.disabled).toBe(false);
        expect(email.value).toBe(credentials.email);
        expect(password.value).toBe(credentials.password);
        expect(authFlowFacadeSpy.restoreAccount).toHaveBeenCalledExactlyOnceWith(credentials, false);
        expect(dialogRefSpy.close).not.toHaveBeenCalled();
    });

    it('restores the deleted account and closes after successful navigation', async () => {
        const { fixture, authFlowFacadeSpy, navigationServiceSpy, dialogRefSpy, host } = await createDeletedAccountPromptAsync();
        authFlowFacadeSpy.restoreAccount.mockReturnValueOnce(of(true));
        const restore = authButton(host, 'button', 'AUTH.LOGIN.RESTORE');
        restore.click();

        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(dialogRefSpy.close).toHaveBeenCalledOnce();
            expect(restore.disabled).toBe(false);
        });
        expect(authFlowFacadeSpy.restoreAccount).toHaveBeenCalledOnce();
        expect(navigationServiceSpy.navigateToReturnUrlAsync).toHaveBeenCalledExactlyOnceWith(null);
    });
});

describe('AuthComponent Google login', () => {
    it('should explain the required password login and retain the credential only in memory', async () => {
        const { authFlowFacadeSpy, component, fixture, initializeGoogle } = createComponent('register');
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(of('accountLinkRequired'));

        requiredItem(initializeGoogle.mock.calls, 0)[0]('google-credential');
        fixture.detectChanges();
        await fixture.whenStable();

        expect(component['authMode']()).toBe('login');
        expect(component['googleLinkRequired']()).toBe(true);
        expect(component['pendingGoogleLinkCredential']).toBe('google-credential');
        expect(component['globalError']()).toBe('AUTH.GOOGLE.LINK_REQUIRED_ACTION');
    });

    it('discards a pending Google link prompt when the user switches tabs before render', async () => {
        const { authFlowFacadeSpy, component, fixture, initializeGoogle } = createComponent('register');
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(of('accountLinkRequired'));

        requiredItem(initializeGoogle.mock.calls, 0)[0]('google-credential');
        expect(component['authMode']()).toBe('login');
        component['changeAuthMode']('register');
        fixture.detectChanges();
        await fixture.whenStable();

        expect(component['authMode']()).toBe('register');
        expect(component['googleLinkRequired']()).toBe(false);
        expect(component['pendingGoogleLinkCredential']).toBeNull();
    });
});

describe('AuthComponent rendered Google confirmation', () => {
    it.each(['accountMismatch', 'accountLinkRequired', 'error'])('retains a login form after Google returns %s', async result => {
        const account = entityId<'user'>('expected-account');
        const { fixture, authFlowFacadeSpy, initializeGoogle, navigationServiceSpy } = createComponent('login', {
            confirmationUserId: account,
        });
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(of(result));
        const host = fixture.nativeElement as HTMLElement;
        requiredItem(initializeGoogle.mock.calls, 0)[0]('google-fixture');
        fixture.detectChanges();
        await fixture.whenStable();

        expect(authFlowFacadeSpy.loginWithGoogle).toHaveBeenCalledExactlyOnceWith({
            credential: 'google-fixture',
            expectedUserId: account,
            rememberMe: true,
        });
        const error = result === 'error' ? 'FORM_ERRORS.UNKNOWN' : 'AUTH.CONFIRM.ACCOUNT_MISMATCH';
        expect(host.querySelector('[role="alert"]')?.textContent).toContain(error);
        expect(host.querySelector('form')).not.toBeNull();
        expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
    });

    it.each(['password', 'email', 'inline', 'return'])(
        'completes a successful Google sign-in through the %s destination',
        async destination => {
            const inline = destination === 'inline';
            const { fixture, authFlowFacadeSpy, authServiceSpy, initializeGoogle, navigationServiceSpy } = createComponent('login', {
                initialReturnUrl: '/profile?tab=security',
                inlineSignIn: inline,
            });
            authServiceSpy.mustChangePassword.mockReturnValue(destination === 'password');
            authServiceSpy.requiresEmailVerification.mockReturnValue(destination === 'email');
            authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(of('success'));
            const signedIn = vi.fn<() => void>();
            fixture.componentInstance.signedIn.subscribe(signedIn);
            requiredItem(initializeGoogle.mock.calls, 0)[0]('google-fixture');
            await fixture.whenStable();
            fixture.detectChanges();

            expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')).toBeNull();
            expect(navigationServiceSpy.navigateToRequiredPasswordChangeAsync).toHaveBeenCalledTimes(Number(destination === 'password'));
            expect(navigationServiceSpy.navigateToEmailVerificationPendingAsync).toHaveBeenCalledTimes(Number(destination === 'email'));
            expect(signedIn).toHaveBeenCalledTimes(Number(inline));
            expect(navigationServiceSpy.navigateToReturnUrlAsync).toHaveBeenCalledTimes(Number(destination === 'return'));
            if (destination === 'return') {
                expect(navigationServiceSpy.navigateToReturnUrlAsync).toHaveBeenCalledWith('/profile?tab=security');
            }
        },
    );
});

describe('AuthComponent Google results after switching tabs', () => {
    it.each(['unknown', 'accountMismatch'] as const)('keeps a late Google %s on the originating tab', async result => {
        const { fixture, authFlowFacadeSpy, initializeGoogle } = createComponent('login');
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<GoogleLoginResult>();
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(pending);

        requiredItem(initializeGoogle.mock.calls, 0)[0]('google-fixture');
        expect(authFlowFacadeSpy.loginWithGoogle).toHaveBeenCalledOnce();
        authButton(host, 'button[role="tab"]', 'AUTH.REGISTER.TITLE').click();
        await fixture.whenStable();
        fixture.detectChanges();

        pending.next(result);
        pending.complete();
        fixture.detectChanges();

        expect(host.querySelector('fd-auth-register-form')).not.toBeNull();
        expect(host.querySelector('[role="alert"]')).toBeNull();
    });

    it('keeps a reopened registration when the earlier Google request needs an account link', async () => {
        const { fixture, authFlowFacadeSpy, initializeGoogle, routerSpy } = createComponent('register');
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<GoogleLoginResult>();
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(pending);

        requiredItem(initializeGoogle.mock.calls, 0)[0]('google-fixture');
        expect(authFlowFacadeSpy.loginWithGoogle).toHaveBeenCalledOnce();
        authButton(host, 'button[role="tab"]', 'AUTH.LOGIN.TITLE').click();
        fixture.detectChanges();
        authButton(host, 'button[role="tab"]', 'AUTH.REGISTER.TITLE').click();
        fixture.detectChanges();
        await fixture.whenStable();

        pending.next('accountLinkRequired');
        pending.complete();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(routerSpy.navigate).not.toHaveBeenCalled();
        expect(host.querySelector('fd-auth-register-form')).not.toBeNull();
        expect(host.querySelector('[role="alert"]')).toBeNull();
    });

    it('still continues a successful Google sign-in after changing tabs', async () => {
        const { fixture, authFlowFacadeSpy, initializeGoogle, navigationServiceSpy } = createComponent('login', {
            initialReturnUrl: '/profile?tab=security',
        });
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<GoogleLoginResult>();
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(pending);

        requiredItem(initializeGoogle.mock.calls, 0)[0]('google-fixture');
        authButton(host, 'button[role="tab"]', 'AUTH.REGISTER.TITLE').click();
        fixture.detectChanges();
        expect(host.querySelector('fd-auth-register-form')).not.toBeNull();
        pending.next('success');
        pending.complete();
        await vi.waitFor(() => {
            expect(navigationServiceSpy.navigateToReturnUrlAsync).toHaveBeenCalledExactlyOnceWith('/profile?tab=security');
        });
    });
});

describe('Admin handoff after a rendered sign-in', () => {
    it('requests one handoff when the session update and sign-in complete together', async () => {
        const authenticated = signal(false);
        const { fixture, authServiceSpy, authFlowFacadeSpy } = createComponent(
            'login',
            { initialAdminReturnUrl: '/users?tab=active' },
            { authenticated },
        );
        const login = new Subject<AuthLoginResult>();
        const handoff = new Subject<never>();
        authServiceSpy.isAdmin.mockReturnValue(true);
        authServiceSpy.startAdminSso.mockReturnValue(handoff);
        authFlowFacadeSpy.login.mockReturnValueOnce(login);

        try {
            submitRenderedLogin(fixture);
            await vi.waitFor(() => {
                expect(authFlowFacadeSpy.login).toHaveBeenCalledOnce();
            });
            expect(authServiceSpy.startAdminSso).not.toHaveBeenCalled();

            authenticated.set(true);
            login.next('success');
            login.complete();
            fixture.detectChanges();
            await waitForAsyncTasksAsync();
            fixture.detectChanges();

            expect(authServiceSpy.startAdminSso).toHaveBeenCalledOnce();
        } finally {
            fixture.destroy();
            handoff.unsubscribe();
        }
    });
});

describe('Admin handoff results from a rendered sign-in', () => {
    const returnPath = '/users?tab=active';
    const account = entityId<'user'>('fixture-admin');

    function createHandoffComponent(): AuthComponentTestContext & { assign: Mock<Location['assign']> } {
        const assign = vi.fn<Location['assign']>();
        const context = createComponent(
            'login',
            { initialAdminReturnUrl: returnPath },
            {
                location: { origin: 'https://diary.example.test', assign },
            },
        );
        context.authServiceSpy.isAdmin.mockReturnValue(true);
        context.authServiceSpy.getUserId.mockReturnValue(account);
        context.authFlowFacadeSpy.login.mockReturnValueOnce(of('success'));
        return { ...context, assign };
    }

    it('asks for confirmation of the same account when the admin service requires a fresh sign-in', async () => {
        const { fixture, authServiceSpy, assign, navigationServiceSpy } = createHandoffComponent();
        const error = new HttpErrorResponse({
            status: HttpStatusCode.Unauthorized,
            error: { error: 'Authentication.ReauthenticationRequired' },
        });
        authServiceSpy.startAdminSso.mockReturnValueOnce(throwError(() => error));

        submitRenderedLogin(fixture);
        await vi.waitFor(() => {
            expect(assign).toHaveBeenCalledOnce();
        });

        const destination = new URL(String(assign.mock.lastCall?.[0]));
        expect(destination.origin).toBe(new URL(environment.adminAppUrl ?? '').origin);
        expect(destination.pathname).toBe('/sign-in');
        expect(destination.searchParams.get('returnUrl')).toBe(returnPath);
        expect(destination.searchParams.get('confirm')).toBe('1');
        expect(new URLSearchParams(destination.hash.slice(1)).get('account')).toBe(account);
        expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
    });

    it('keeps the active page when a pending admin handoff completes after the dialog closes', async () => {
        const { fixture, authServiceSpy, assign, navigationServiceSpy } = createHandoffComponent();
        const handoff = new Subject<{ code: string; expiresAtUtc: string }>();
        authServiceSpy.startAdminSso.mockReturnValueOnce(handoff);
        submitRenderedLogin(fixture);
        await vi.waitFor(() => {
            expect(authServiceSpy.startAdminSso).toHaveBeenCalledOnce();
        });

        fixture.destroy();
        handoff.next({ code: 'fixture-admin-code', expiresAtUtc: '2026-01-01T00:01:00Z' });
        handoff.complete();
        await waitForAsyncTasksAsync();

        expect(assign).not.toHaveBeenCalled();
        expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
    });
});

describe('Rendered navigation after sign-in with an unavailable admin destination', () => {
    it('opens the configured admin home when the requested admin page cannot be parsed', async () => {
        const assign = vi.fn<Location['assign']>();
        const { fixture, authServiceSpy, authFlowFacadeSpy } = createComponent(
            'login',
            { initialAdminReturnUrl: 'https://[' },
            { location: { origin: 'https://diary.example.test', assign } },
        );
        const code = 'fixture-handoff';
        authServiceSpy.isAdmin.mockReturnValue(true);
        authServiceSpy.startAdminSso.mockReturnValueOnce(of({ code, expiresAtUtc: '2026-01-01T00:01:00Z' }));
        authFlowFacadeSpy.login.mockReturnValueOnce(of('success'));

        submitRenderedLogin(fixture);
        await vi.waitFor(() => {
            expect(assign).toHaveBeenCalledExactlyOnceWith(new URL(`/#code=${code}`, environment.adminAppUrl).toString());
        });
        expect(authServiceSpy.startAdminSso).toHaveBeenCalledOnce();
    });

    it.each(['', undefined])('continues to the diary when the admin app setting is %s', async adminUrl => {
        const savedAdminUrl = environment.adminAppUrl;
        const returnUrl = '/diary?view=today';
        const assign = vi.fn<Location['assign']>();
        environment.adminAppUrl = adminUrl;
        try {
            const { fixture, authServiceSpy, authFlowFacadeSpy, navigationServiceSpy } = createComponent(
                'login',
                { initialReturnUrl: returnUrl, initialAdminReturnUrl: '/users' },
                { location: { origin: 'https://diary.example.test', assign } },
            );
            authServiceSpy.isAdmin.mockReturnValue(true);
            authFlowFacadeSpy.login.mockReturnValueOnce(of('success'));
            submitRenderedLogin(fixture);

            await vi.waitFor(() => {
                expect(navigationServiceSpy.navigateToReturnUrlAsync).toHaveBeenCalledExactlyOnceWith(returnUrl);
            });
            expect(authServiceSpy.startAdminSso).not.toHaveBeenCalled();
            expect(assign).not.toHaveBeenCalled();
        } finally {
            environment.adminAppUrl = savedAdminUrl;
        }
    });
});

describe('AuthComponent register', () => {
    it('submits the rendered registration form and shows an address conflict', async () => {
        const { authFlowFacadeSpy, component, fixture } = createComponent('register');
        authFlowFacadeSpy.register.mockReturnValue(of('emailExists'));
        component['registerModel'].set({
            email: 'taken@example.com',
            password: 'password123',
            agreeTerms: true,
        });

        fixture.detectChanges();
        submitAuthForm(fixture.nativeElement as HTMLElement);
        await fixture.whenStable();

        expect(authFlowFacadeSpy.register).toHaveBeenCalledOnce();
        expect(component['registerForm'].email().getError('userExists')).toBeDefined();
    });

    it('keeps the registration password field free of errors while typing before blur', () => {
        const { fixture } = createComponent('register');
        const host = fixture.nativeElement as HTMLElement;
        const password = updateRegistrationInput(host, 'password', 'abc');
        fixture.detectChanges();

        expect(password.getAttribute('aria-invalid')).toBeNull();
        expect(host.textContent).not.toContain('FORM_ERRORS.PASSWORD.MIN_LENGTH');
    });

    it('shows the registration password error after leaving the field', () => {
        const { fixture } = createComponent('register');
        const host = fixture.nativeElement as HTMLElement;
        const password = updateRegistrationInput(host, 'password', 'abc');
        password.focus();
        password.blur();
        fixture.detectChanges();

        expect(password.getAttribute('aria-invalid')).toBe('true');
        expect(host.textContent).toContain('FORM_ERRORS.PASSWORD.MIN_LENGTH');
    });

    it('should show register field errors after invalid submit', async () => {
        const { authFlowFacadeSpy, component } = createComponent('register');

        await submit(component['registerForm']);

        expect(component['registerForm'].email().touched()).toBe(true);
        expect(component['registerFieldErrors']().email).toContain('FORM_ERRORS.REQUIRED');
        expect(authFlowFacadeSpy.register).not.toHaveBeenCalled();
    });

    it('should require privacy policy acceptance before registration', async () => {
        const { authFlowFacadeSpy, component } = createComponent('register');
        component['registerModel'].set({
            email: 'user@example.com',
            password: 'password123',
            agreeTerms: false,
        });

        await submit(component['registerForm']);

        expect(component['registerForm'].agreeTerms().touched()).toBe(true);
        expect(component['registerFieldErrors']().agreeTerms).toContain('FORM_ERRORS.REQUIRED');
        expect(authFlowFacadeSpy.register).not.toHaveBeenCalled();
    });
});

describe('AuthComponent registration email feedback', () => {
    const taken = 'taken@example.test';
    const fresh = 'fresh@example.test';
    const password = 'original-password';
    const conflict = 'FORM_ERRORS.USER_EXISTS';

    it('keeps the address conflict when only the password is edited', async () => {
        const { authFlowFacadeSpy, fixture } = createComponent('register');
        const host = fixture.nativeElement as HTMLElement;
        authFlowFacadeSpy.register.mockReturnValueOnce(of('emailExists')).mockReturnValue(of('success'));

        fillRegistration(host, taken, password);
        fixture.detectChanges();
        submitAuthForm(host);
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.textContent).toContain(conflict);

        updateRegistrationInput(host, 'password', 'replacement-password');
        fixture.detectChanges();
        await fixture.whenStable();
        expect(host.textContent).toContain(conflict);
        submitAuthForm(host);
        await fixture.whenStable();
        expect(authFlowFacadeSpy.register).toHaveBeenCalledOnce();

        updateRegistrationInput(host, 'email', fresh);
        fixture.detectChanges();
        submitAuthForm(host);
        await fixture.whenStable();
        expect(authFlowFacadeSpy.register).toHaveBeenNthCalledWith(2, { email: fresh, password: 'replacement-password', agreeTerms: true });
    });

    it('applies a late conflict only to the address submitted with that request', async () => {
        const { authFlowFacadeSpy, fixture } = createComponent('register');
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<AuthRegisterResult>();
        authFlowFacadeSpy.register.mockReturnValueOnce(pending).mockReturnValue(of('success'));

        fillRegistration(host, taken, password);
        fixture.detectChanges();
        submitAuthForm(host);
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.register).toHaveBeenCalledExactlyOnceWith({ email: taken, password, agreeTerms: true });
        });

        updateRegistrationInput(host, 'email', fresh);
        fixture.detectChanges();
        expect(host.querySelector('form')?.getAttribute('aria-busy')).toBe('true');
        pending.next('emailExists');
        pending.complete();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.querySelector('form')?.getAttribute('aria-busy')).toBe('false');
        });
        await fixture.whenStable();
        expect(host.textContent).not.toContain(conflict);

        submitAuthForm(host);
        await fixture.whenStable();
        expect(authFlowFacadeSpy.register).toHaveBeenNthCalledWith(2, { email: fresh, password, agreeTerms: true });
    });
});

function fillRegistration(host: HTMLElement, email: string, password: string): void {
    updateRegistrationInput(host, 'email', email);
    updateRegistrationInput(host, 'password', password);
    const terms = host.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (terms === null) {
        throw new Error('Expected the rendered registration terms checkbox');
    }
    terms.click();
}

function updateRegistrationInput(host: HTMLElement, type: 'email' | 'password', value: string): HTMLInputElement {
    const input = host.querySelector<HTMLInputElement>(`input[type="${type}"]`);
    if (input === null || input.disabled) {
        throw new Error(`Expected an editable registration ${type} input`);
    }
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return input;
}

describe('AuthComponent register results', () => {
    it('should mark email as existing when register returns conflict', async () => {
        const { authFlowFacadeSpy, component } = createComponent('register');
        authFlowFacadeSpy.register.mockReturnValue(of('emailExists'));
        component['registerModel'].set({
            email: 'taken@example.com',
            password: 'password123',
            agreeTerms: true,
        });

        await submit(component['registerForm']);

        expect(component['registerForm'].email().getError('userExists')).toBeDefined();
        expect(component['isSubmitting']()).toBe(false);
    });

    it('should show deleted-account error when register returns accountDeleted', async () => {
        const { authFlowFacadeSpy, component } = createComponent('register');
        authFlowFacadeSpy.register.mockReturnValue(of('accountDeleted'));
        component['registerModel'].set({
            email: 'deleted@example.com',
            password: 'password123',
            agreeTerms: true,
        });

        await submit(component['registerForm']);

        expect(component['globalError']()).toBe('AUTH.REGISTER.ACCOUNT_DELETED');
        expect(component['isSubmitting']()).toBe(false);
    });

    it('should navigate to email verification and close dialog after successful registration', async () => {
        const { authFlowFacadeSpy, component, dialogRefSpy, navigationServiceSpy } = createComponent('register');
        authFlowFacadeSpy.register.mockReturnValue(of('success'));
        component['registerModel'].set({
            email: 'new@example.com',
            password: 'password123',
            agreeTerms: true,
        });

        await submit(component['registerForm']);

        expect(authFlowFacadeSpy.register).toHaveBeenCalledOnce();
        expect(navigationServiceSpy.navigateToEmailVerificationPendingAsync).toHaveBeenCalledOnce();
        expect(dialogRefSpy.close).toHaveBeenCalledOnce();
        expect(component['globalError']()).toBeNull();
    });
});

function emailCodeInput(host: HTMLElement, selector: string): HTMLInputElement {
    const element = host.querySelector(selector);
    if (!(element instanceof HTMLInputElement)) {
        throw new Error(`Expected the rendered control ${selector}`);
    }
    return element;
}

function openEmailCodeForm(fixture: ComponentFixture<AuthComponent>): HTMLElement {
    const host = fixture.nativeElement as HTMLElement;
    const entry = host.querySelector('[data-testid="email-code-entry"] button');
    if (!(entry instanceof HTMLButtonElement)) {
        throw new Error('Missing email code action');
    }
    entry.click();
    fixture.detectChanges();
    expect(host.querySelector('input[type="password"]')).toBeNull();
    return host;
}

async function requestCodeAsync(fixture: ComponentFixture<AuthComponent>): Promise<HTMLElement> {
    enterAuthEmail(fixture, 'reader@example.test');
    const host = openEmailCodeForm(fixture);
    emailCodeInput(host, '.auth__terms input').click();
    submitAuthForm(host);
    await fixture.whenStable();
    fixture.detectChanges();
    return host;
}

function enterCode(host: HTMLElement, value: string): void {
    const code = emailCodeInput(host, '#auth-email-code');
    code.value = value;
    code.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Sign-in with an email code', () => {
    it('requires a valid address and privacy acknowledgement before requesting a code', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent();
        enterAuthEmail(fixture, 'reader@example.test');
        const host = openEmailCodeForm(fixture);
        expect(loginInput(host, 'email').value).toBe('reader@example.test');
        submitAuthForm(host);
        await fixture.whenStable();
        expect(authFlowFacadeSpy.requestEmailLoginCode).not.toHaveBeenCalled();
        enterAuthEmail(fixture, 'invalid');
        emailCodeInput(host, '.auth__terms input').click();
        submitAuthForm(host);
        await fixture.whenStable();
        expect(authFlowFacadeSpy.requestEmailLoginCode).not.toHaveBeenCalled();
        expect(host.querySelector('#auth-email-code')).toBeNull();
    });

    it('offers the same code flow on registration and preserves the address and acknowledgement', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent('register');
        fillRenderedRegistration(fixture);
        const host = openEmailCodeForm(fixture);
        expect(emailCodeInput(host, '.auth__terms input').checked).toBe(true);
        submitAuthForm(host);
        await fixture.whenStable();
        fixture.detectChanges();
        expect(authFlowFacadeSpy.requestEmailLoginCode).toHaveBeenCalledExactlyOnceWith('register@example.test');
        expect(host.querySelector('#auth-email-code')).toBeInstanceOf(HTMLInputElement);
        expect(authFlowFacadeSpy.register).not.toHaveBeenCalled();
        expect(authFlowFacadeSpy.loginWithEmailCode).not.toHaveBeenCalled();
    });

    it('supports numeric autofill and leading zeros, preserves remember me, and completes normal navigation', async () => {
        const { fixture, authFlowFacadeSpy, navigationServiceSpy, dialogRefSpy } = createComponent('login', {
            initialReturnUrl: '/products',
        });
        emailCodeInput(fixture.nativeElement as HTMLElement, 'input[type="checkbox"]').click();
        const host = await requestCodeAsync(fixture);
        const input = emailCodeInput(host, '#auth-email-code');
        expect(input.autocomplete).toBe('one-time-code');
        expect(input.inputMode).toBe('numeric');
        expect(input.maxLength).toBe('001234'.length);
        expect(input.type).toBe('text');
        expect(emailCodeInput(host, 'input[type="checkbox"]').checked).toBe(true);
        enterCode(host, '12x456');
        submitAuthForm(host);
        await fixture.whenStable();
        expect(authFlowFacadeSpy.loginWithEmailCode).not.toHaveBeenCalled();
        enterCode(host, '001234');
        submitAuthForm(host);
        await fixture.whenStable();
        expect(authFlowFacadeSpy.loginWithEmailCode).toHaveBeenCalledExactlyOnceWith({
            email: 'reader@example.test',
            code: '001234',
            rememberMe: true,
        });
        expect(navigationServiceSpy.navigateToReturnUrlAsync).toHaveBeenCalledExactlyOnceWith('/products');
        expect(dialogRefSpy.close).toHaveBeenCalledOnce();
    });
});

describe('Email code retries and access', () => {
    it('does not reveal an address on send failure and clears the error before retry', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent();
        authFlowFacadeSpy.requestEmailLoginCode.mockReturnValueOnce(of('rateLimited'));
        const host = await requestCodeAsync(fixture);
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('FORM_ERRORS.RATE_LIMITED');
        expect(host.querySelector('#auth-email-code')).toBeNull();
        enterAuthEmail(fixture, 'different@example.test');
        submitAuthForm(host);
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(host.querySelector('#auth-email-code')).toBeInstanceOf(HTMLInputElement);
        expect(authFlowFacadeSpy.requestEmailLoginCode).toHaveBeenLastCalledWith('different@example.test');
    });

    it('prevents duplicate verification and ignores late errors after switching to registration', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent();
        const pending = new Subject<AuthLoginResult>();
        authFlowFacadeSpy.loginWithEmailCode.mockReturnValueOnce(pending);
        const host = await requestCodeAsync(fixture);
        enterCode(host, '123456');
        submitAuthForm(host);
        fixture.detectChanges();
        expect(authButton(host, 'button', 'AUTH.EMAIL_CODE.CONTINUE').disabled).toBe(true);
        submitAuthForm(host);
        expect(authFlowFacadeSpy.loginWithEmailCode).toHaveBeenCalledOnce();
        authButton(host, 'button[role="tab"]', 'AUTH.REGISTER.TITLE').click();
        fixture.detectChanges();
        pending.next('invalidCredentials');
        pending.complete();
        await fixture.whenStable();
        expect(host.querySelector('fd-auth-register-form')).toBeInstanceOf(HTMLElement);
        expect(host.textContent).not.toContain('AUTH.EMAIL_CODE.INVALID');
    });
});

describe('Email code recovery and availability', () => {
    it('shows an invalid code error, resumes the same pending code without resending, and discards it on back', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent();
        authFlowFacadeSpy.loginWithEmailCode.mockReturnValueOnce(of('invalidCredentials'));
        const host = await requestCodeAsync(fixture);
        enterCode(host, '001234');
        submitAuthForm(host);
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.EMAIL_CODE.INVALID');
        expect(authButton(host, 'button', 'AUTH.EMAIL_CODE.WAIT').disabled).toBe(true);
        authButton(host, 'button', 'AUTH.EMAIL_CODE.EDIT').click();
        fixture.detectChanges();
        expect(loginInput(host, 'email').value).toBe('reader@example.test');
        authButton(host, 'button', 'AUTH.EMAIL_CODE.ENTER').click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(emailCodeInput(host, '#auth-email-code').value).toBe('');
        expect(authFlowFacadeSpy.requestEmailLoginCode).toHaveBeenCalledOnce();
        expect(host.textContent).not.toContain('AUTH.EMAIL_CODE.INVALID');
        authButton(host, 'button', 'AUTH.EMAIL_CODE.BACK').click();
        fixture.detectChanges();
        expect(loginInput(host, 'email').value).toBe('reader@example.test');
        expect(loginInput(host, 'password').value).toBe('');
    });

    it('keeps an in-flight challenge request from affecting another tab', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent();
        const pending = new Subject<AuthEmailRequestResult>();
        authFlowFacadeSpy.requestEmailLoginCode.mockReturnValueOnce(pending);
        const host = await requestCodeAsync(fixture);
        expect(authButton(host, 'button', 'AUTH.EMAIL_CODE.SEND').disabled).toBe(true);
        submitAuthForm(host);
        expect(authFlowFacadeSpy.requestEmailLoginCode).toHaveBeenCalledOnce();
        authButton(host, 'button[role="tab"]', 'AUTH.REGISTER.TITLE').click();
        fixture.detectChanges();
        pending.next('rateLimited');
        pending.complete();
        await fixture.whenStable();
        expect(host.querySelector('fd-auth-register-form')).toBeInstanceOf(HTMLElement);
        expect(host.textContent).not.toContain('FORM_ERRORS.RATE_LIMITED');
    });

    it.each([{ confirmationUserId: 'owner' }, { initialAdminReturnUrl: '/admin' }, { inlineSignIn: true }, { hideTelegram: true }])(
        'does not offer code login during a restricted flow %o',
        inputs => {
            const { fixture } = createComponent('login', inputs);
            expect((fixture.nativeElement as HTMLElement).querySelector('[data-testid="email-code-entry"]')).toBeNull();
        },
    );
});

describe('AuthComponent password reset', () => {
    it('clears a failed request before retry and keeps the successful confirmation free of the old error', async () => {
        const { authFlowFacadeSpy, component, fixture } = createComponent();
        const retry = new Subject<'success'>();
        authFlowFacadeSpy.requestPasswordReset.mockReturnValueOnce(of('unknown')).mockReturnValueOnce(retry.asObservable());
        component['onPasswordResetOpen']();
        component['passwordResetModel'].set({ email: 'user@example.test' });
        fixture.detectChanges();
        await component['requestPasswordResetAsync']();
        expect(component['globalError']()).toBe('FORM_ERRORS.UNKNOWN');

        const pending = component['requestPasswordResetAsync']();
        expect(component['globalError']()).toBeNull();
        expect(component['isPasswordResetting']()).toBe(true);
        retry.next('success');
        retry.complete();
        await pending;

        expect(component['passwordResetSent']()).toBe(true);
        expect(component['globalError']()).toBeNull();
    });

    it('submits the rendered password-reset form and announces that the email was sent', async () => {
        const { authFlowFacadeSpy, component, fixture } = createComponent('login');
        authFlowFacadeSpy.requestPasswordReset.mockReturnValue(of('success'));
        const host = fixture.nativeElement as HTMLElement;
        authButton(host, 'button[type="button"]', 'AUTH.LOGIN.FORGOT_PASSWORD').click();
        fixture.detectChanges();
        const email = loginInput(host, 'email');
        email.value = 'user@example.com';
        email.dispatchEvent(new Event('input', { bubbles: true }));

        submitAuthForm(host);
        await fixture.whenStable();
        fixture.detectChanges();

        expect(authFlowFacadeSpy.requestPasswordReset).toHaveBeenCalledExactlyOnceWith({ email: 'user@example.com' });
        expect(component['passwordResetSent']()).toBe(true);
        expect(host.querySelector('[role="status"]')?.textContent).toContain('AUTH.RESET.SENT');
    });

    it('retains the entered address when reset reopens before the login fields remount', () => {
        const { component, fixture } = createComponent();
        const host = fixture.nativeElement as HTMLElement;
        enterAuthEmail(fixture, 'user@example.com');
        authButton(host, 'button', 'AUTH.LOGIN.FORGOT_PASSWORD').click();
        fixture.detectChanges();
        expect(loginInput(host, 'email').value).toBe('user@example.com');

        authButton(host, 'button', 'AUTH.RESET.BACK').click();
        expect(host.querySelector('fd-auth-login-form')).toBeNull();
        component['onPasswordResetOpen']();
        fixture.detectChanges();
        expect(host.querySelector('fd-auth-password-reset-form')).not.toBeNull();
        expect(loginInput(host, 'email').value).toBe('user@example.com');
    });
});

describe('Password reset cooldown', () => {
    it('should mark reset as sent and start cooldown after successful request', async () => {
        const { authFlowFacadeSpy, component } = createComponent();
        authFlowFacadeSpy.requestPasswordReset.mockReturnValue(of('success'));
        component['onPasswordResetOpen']();
        component['passwordResetModel'].set({ email: 'user@example.com' });

        await submit(component['passwordResetForm']);

        expect(authFlowFacadeSpy.requestPasswordReset).toHaveBeenCalledOnce();
        expect(component['passwordResetSent']()).toBe(true);
        expect(component['passwordResetCooldownSeconds']()).toBe(2);
        expect(component['isPasswordResetting']()).toBe(false);
    });

    it('should explain throttling and preserve the reset email without starting a success cooldown', async () => {
        const { authFlowFacadeSpy, component } = createComponent();
        authFlowFacadeSpy.requestPasswordReset.mockReturnValue(of('rateLimited'));
        component['onPasswordResetOpen']();
        component['passwordResetModel'].set({ email: 'user@example.com' });

        await submit(component['passwordResetForm']);

        expect(component['globalError']()).toBe('FORM_ERRORS.RATE_LIMITED');
        expect(component['passwordResetModel']().email).toBe('user@example.com');
        expect(component['passwordResetSent']()).toBe(false);
        expect(component['passwordResetCooldownSeconds']()).toBe(0);
        expect(component['isPasswordResetting']()).toBe(false);
    });

    it('should not submit password reset during cooldown', async () => {
        const { authFlowFacadeSpy, component } = createComponent();
        component['onPasswordResetOpen']();
        component['passwordResetModel'].set({ email: 'user@example.com' });
        component['passwordResetCooldownSeconds'].set(1);

        await submit(component['passwordResetForm']);

        expect(authFlowFacadeSpy.requestPasswordReset).not.toHaveBeenCalled();
    });
});

describe('rendered auth form ownership', () => {
    it.each([
        { linked: false, result: 'failed' },
        { linked: true, result: 'success' },
    ])('reports $result on the profile after linking a Google identity through a password login', async ({ linked, result }) => {
        const { fixture, authFlowFacadeSpy, initializeGoogle, navigationServiceSpy, dialogRefSpy } = createComponent('register');
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(of('accountLinkRequired'));
        authFlowFacadeSpy.login.mockReturnValueOnce(of('success'));
        authFlowFacadeSpy.linkGoogle.mockReturnValueOnce(of(linked));

        requiredItem(initializeGoogle.mock.calls, 0)[0]('google-fixture');
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent).toContain(
                'AUTH.GOOGLE.LINK_REQUIRED_ACTION',
            );
        });
        submitRenderedLogin(fixture);

        await vi.waitFor(() => {
            expect(navigationServiceSpy.navigateToProfileAsync).toHaveBeenCalledExactlyOnceWith({ googleLink: result });
        });
        expect(authFlowFacadeSpy.linkGoogle).toHaveBeenCalledExactlyOnceWith('google-fixture');
        expect(fixture.componentInstance['pendingGoogleLinkCredential']).toBeNull();
        expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
        expect(dialogRefSpy.close).toHaveBeenCalledOnce();
    });

    it('leaves navigation to the current page when a password login completes after the form closes', async () => {
        const { fixture, authFlowFacadeSpy, navigationServiceSpy, dialogRefSpy } = createComponent('login', {
            initialReturnUrl: '/profile',
        });
        const login = new Subject<AuthLoginResult>();
        authFlowFacadeSpy.login.mockReturnValueOnce(login);
        submitRenderedLogin(fixture);
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.login).toHaveBeenCalledOnce();
        });

        fixture.destroy();
        login.next('success');
        login.complete();
        await waitForAsyncTasksAsync();

        expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
        expect(dialogRefSpy.close).not.toHaveBeenCalled();
    });

    it('leaves navigation to the current page when Google sign-in completes after the form closes', async () => {
        const { fixture, authFlowFacadeSpy, initializeGoogle, navigationServiceSpy, dialogRefSpy } = createComponent('login', {
            initialReturnUrl: '/profile',
        });
        const login = new Subject<GoogleLoginResult>();
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(login);
        requiredItem(initializeGoogle.mock.calls, 0)[0]('google-fixture');
        expect(authFlowFacadeSpy.loginWithGoogle).toHaveBeenCalledOnce();

        fixture.destroy();
        login.next('success');
        login.complete();
        await waitForAsyncTasksAsync();

        expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
        expect(dialogRefSpy.close).not.toHaveBeenCalled();
    });
});

describe('AuthComponent native navigation controls', () => {
    it('returns from password reset to login with the entered address and no reset error', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent('login');
        const host = fixture.nativeElement as HTMLElement;
        const email = 'return-to-sign-in@example.test';
        enterAuthEmail(fixture, email);
        authFlowFacadeSpy.requestPasswordReset.mockReturnValueOnce(of('rateLimited'));

        authButton(host, 'button', 'AUTH.LOGIN.FORGOT_PASSWORD').click();
        fixture.detectChanges();
        expect(loginInput(host, 'email').value).toBe(email);
        submitAuthForm(host);
        await waitForAsyncTasksAsync();
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('FORM_ERRORS.RATE_LIMITED');

        authButton(host, 'button', 'AUTH.RESET.BACK').click();
        fixture.detectChanges();
        expect(host.querySelector('fd-auth-login-form')).not.toBeNull();
        expect(loginInput(host, 'email').value).toBe(email);
        expect(host.querySelector('[role="alert"]')).toBeNull();
    });

    it('switches the shipped tab to registration and surfaces a throttled native form submission', async () => {
        const { fixture, authFlowFacadeSpy, routerSpy } = createComponent('login');
        const host = fixture.nativeElement as HTMLElement;
        authButton(host, 'button[role="tab"]', 'AUTH.REGISTER.TITLE').click();
        fixture.detectChanges();
        expect(host.querySelector('fd-auth-register-form')).not.toBeNull();
        expect(routerSpy.navigate).not.toHaveBeenCalled();
        authFlowFacadeSpy.register.mockReturnValueOnce(of('rateLimited'));

        fillRenderedRegistration(fixture);
        submitAuthForm(host);
        await waitForAsyncTasksAsync();
        fixture.detectChanges();

        expect(authFlowFacadeSpy.register).toHaveBeenCalledOnce();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('FORM_ERRORS.RATE_LIMITED');
    });
});

describe('Native account restoration and sign-in ownership', () => {
    it('keeps sign-in unavailable while restoring and allows sign-in after the server rejects restoration', async () => {
        const { fixture, authFlowFacadeSpy, host } = await createDeletedAccountPromptAsync();
        const pendingRestore = new Subject<boolean>();
        authFlowFacadeSpy.restoreAccount.mockReturnValueOnce(pendingRestore);
        authFlowFacadeSpy.login.mockReturnValue(of('invalidCredentials'));
        const restore = authButton(host, 'button', 'AUTH.LOGIN.RESTORE');
        const signIn = authButton(host, 'button[type="submit"]', 'AUTH.LOGIN.LOGIN');

        restore.click();
        restore.click();
        fixture.detectChanges();
        signIn.click();
        await waitForAsyncTasksAsync();
        fixture.detectChanges();

        expect(authFlowFacadeSpy.login).toHaveBeenCalledOnce();
        expect(authFlowFacadeSpy.restoreAccount).toHaveBeenCalledOnce();
        expect(signIn.disabled).toBe(true);
        expect(restore.disabled).toBe(true);
        expect(host.querySelector('form')?.getAttribute('aria-busy')).toBe('true');

        pendingRestore.next(false);
        pendingRestore.complete();
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.LOGIN.RESTORE_ERROR');
        expect(signIn.disabled).toBe(false);
        expect(restore.disabled).toBe(false);

        signIn.click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.querySelector('[role="alert"]')?.textContent).toContain('FORM_ERRORS.INVALID_CREDENTIALS');
        });
        expect(authFlowFacadeSpy.login).toHaveBeenCalledTimes(2);
    });

    it('waits for the destination after successful restoration and can sign in again after that navigation fails', async () => {
        const { fixture, authFlowFacadeSpy, navigationServiceSpy, dialogRefSpy, host } = await createDeletedAccountPromptAsync();
        const pendingDestination = new Subject<void>();
        navigationServiceSpy.navigateToReturnUrlAsync.mockReturnValueOnce(firstValueFrom(pendingDestination));
        authFlowFacadeSpy.restoreAccount.mockReturnValueOnce(of(true)).mockReturnValue(of(false));
        authFlowFacadeSpy.login.mockReturnValue(of('success'));
        const restore = authButton(host, 'button', 'AUTH.LOGIN.RESTORE');
        const signIn = authButton(host, 'button[type="submit"]', 'AUTH.LOGIN.LOGIN');

        restore.click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(navigationServiceSpy.navigateToReturnUrlAsync).toHaveBeenCalledOnce();
        });
        restore.click();
        await waitForAsyncTasksAsync();
        fixture.detectChanges();

        expect(authFlowFacadeSpy.restoreAccount).toHaveBeenCalledOnce();
        expect(authFlowFacadeSpy.login).toHaveBeenCalledOnce();
        expect(restore.disabled).toBe(true);
        expect(signIn.disabled).toBe(true);
        expect(dialogRefSpy.close).not.toHaveBeenCalled();

        pendingDestination.error(new Error('Fixture route unavailable'));
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.querySelector('[role="alert"]')?.textContent).toContain('FORM_ERRORS.UNKNOWN');
        });
        expect(signIn.disabled).toBe(false);
        expect(dialogRefSpy.close).not.toHaveBeenCalled();

        signIn.click();
        await vi.waitFor(() => {
            expect(dialogRefSpy.close).toHaveBeenCalledOnce();
        });
        expect(navigationServiceSpy.navigateToReturnUrlAsync).toHaveBeenCalledTimes(2);
    });
});

describe('Native form state while the authentication destination loads', () => {
    it.each([
        { mode: 'login', destination: 'navigateToReturnUrlAsync', submitLabel: 'AUTH.LOGIN.LOGIN' },
        { mode: 'register', destination: 'navigateToEmailVerificationPendingAsync', submitLabel: 'AUTH.REGISTER.REGISTER' },
    ] as const)('keeps the $mode form busy until navigation completes', async ({ mode, destination, submitLabel }) => {
        const { fixture, authFlowFacadeSpy, navigationServiceSpy, dialogRefSpy } = createComponent(mode);
        const host = fixture.nativeElement as HTMLElement;
        const pendingNavigation = new Subject<void>();
        const navigate = navigationServiceSpy[destination];
        navigate.mockReturnValueOnce(firstValueFrom(pendingNavigation));
        const request = authFlowFacadeSpy[mode];
        request.mockReturnValue(of('success'));
        const submitButton = authButton(host, 'button[type="submit"]', submitLabel);

        if (mode === 'login') {
            submitRenderedLogin(fixture);
        } else {
            fillRenderedRegistration(fixture);
            submitButton.click();
        }
        await vi.waitFor(() => {
            expect(navigate).toHaveBeenCalledOnce();
        });
        fixture.detectChanges();
        const busyDuringNavigation = host.querySelector('form')?.getAttribute('aria-busy');
        const disabledDuringNavigation = submitButton.disabled;
        submitButton.click();
        expect(dialogRefSpy.close).not.toHaveBeenCalled();

        pendingNavigation.next();
        pendingNavigation.complete();
        await vi.waitFor(() => {
            expect(dialogRefSpy.close).toHaveBeenCalledOnce();
        });
        expect(busyDuringNavigation).toBe('true');
        expect(disabledDuringNavigation).toBe(true);
        expect(request).toHaveBeenCalledOnce();
        expect(navigate).toHaveBeenCalledOnce();
    });
});

describe('Account restoration after browser autofill', () => {
    it.each(['sign-in', 'restore'])('does not reuse a silently cleared native password for %s', async action => {
        const { fixture, authFlowFacadeSpy, host } = await createDeletedAccountPromptAsync();
        authFlowFacadeSpy.login.mockReturnValue(of('invalidCredentials'));
        authFlowFacadeSpy.restoreAccount.mockReturnValue(of(false));
        const password = loginInput(host, 'password');
        password.value = '';

        const button =
            action === 'sign-in'
                ? authButton(host, 'button[type="submit"]', 'AUTH.LOGIN.LOGIN')
                : authButton(host, 'button', 'AUTH.LOGIN.RESTORE');
        button.click();
        await waitForAsyncTasksAsync();
        fixture.detectChanges();

        expect(authFlowFacadeSpy.login).toHaveBeenCalledOnce();
        expect(authFlowFacadeSpy.restoreAccount).not.toHaveBeenCalled();
        expect(password.value).toBe('');
        expect(host.textContent).not.toContain('AUTH.LOGIN.ACCOUNT_DELETED');
    });

    it('requires a fresh sign-in when the browser replaces the displayed account before restoration', async () => {
        const { fixture, authFlowFacadeSpy, host } = await createDeletedAccountPromptAsync();
        authFlowFacadeSpy.restoreAccount.mockReturnValue(of(false));
        const email = 'another-autofilled-account@example.test';
        const password = 'another-autofilled-password';
        loginInput(host, 'email').value = email;
        loginInput(host, 'password').value = password;

        authButton(host, 'button', 'AUTH.LOGIN.RESTORE').click();
        expect(authFlowFacadeSpy.restoreAccount).not.toHaveBeenCalled();
        fixture.detectChanges();
        expect(host.textContent).not.toContain('AUTH.LOGIN.RESTORE');

        authFlowFacadeSpy.login.mockReturnValueOnce(of('accountDeleted'));
        authButton(host, 'button[type="submit"]', 'AUTH.LOGIN.LOGIN').click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.LOGIN.ACCOUNT_DELETED');
        });
        expect(authFlowFacadeSpy.login).toHaveBeenCalledTimes(2);
        expect(authFlowFacadeSpy.login).toHaveBeenLastCalledWith(expect.objectContaining({ email, password }));
        authButton(host, 'button', 'AUTH.LOGIN.RESTORE').click();
        expect(authFlowFacadeSpy.restoreAccount).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ email, password }), false);
    });
});

describe('Account restoration before the prompt redraws', () => {
    it('requires a fresh sign-in for an address entered before the restore prompt redraws', async () => {
        const { fixture, authFlowFacadeSpy, host } = await createDeletedAccountPromptAsync();
        authFlowFacadeSpy.restoreAccount.mockReturnValue(of(false));
        const email = loginInput(host, 'email');
        const replacement = 'replacement-account@example.test';
        const restore = authButton(host, 'button', 'AUTH.LOGIN.RESTORE');

        email.value = replacement;
        email.dispatchEvent(new Event('input', { bubbles: true }));
        expect(restore.isConnected).toBe(true);
        restore.click();

        expect(authFlowFacadeSpy.restoreAccount).not.toHaveBeenCalled();
        fixture.detectChanges();
        expect(host.textContent).not.toContain('AUTH.LOGIN.RESTORE');

        authFlowFacadeSpy.login.mockReturnValueOnce(of('accountDeleted'));
        authButton(host, 'button[type="submit"]', 'AUTH.LOGIN.LOGIN').click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.LOGIN.ACCOUNT_DELETED');
        });
        expect(authFlowFacadeSpy.login).toHaveBeenCalledTimes(2);
        expect(authFlowFacadeSpy.login).toHaveBeenLastCalledWith(expect.objectContaining({ email: replacement }));
        authButton(host, 'button', 'AUTH.LOGIN.RESTORE').click();
        expect(authFlowFacadeSpy.restoreAccount).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ email: replacement }), false);
    });

    it('focuses the newly invalid address before the restore prompt redraws', async () => {
        const { fixture, authFlowFacadeSpy, host } = await createDeletedAccountPromptAsync();
        const email = loginInput(host, 'email');
        const restore = authButton(host, 'button', 'AUTH.LOGIN.RESTORE');
        restore.focus();
        expect(document.activeElement).toBe(restore);

        email.value = 'missing-at-symbol';
        email.dispatchEvent(new Event('input', { bubbles: true }));
        expect(restore.isConnected).toBe(true);
        restore.click();

        expect(authFlowFacadeSpy.restoreAccount).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(email);
        fixture.detectChanges();
        expect(email.getAttribute('aria-invalid')).toBe('true');
    });
});

async function createDeletedAccountPromptAsync(): Promise<AuthComponentTestContext & { host: HTMLElement }> {
    const context = createComponent('login');
    const { fixture, authFlowFacadeSpy } = context;
    const host = fixture.nativeElement as HTMLElement;
    authFlowFacadeSpy.login.mockReturnValueOnce(of('accountDeleted'));
    submitRenderedLogin(fixture);
    await vi.waitFor(() => {
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.LOGIN.ACCOUNT_DELETED');
    });
    return { ...context, host };
}

describe('Authentication controls during an in-flight Google result', () => {
    it('leaves the existing Google request in control when the registration button is clicked before redraw', async () => {
        const { fixture, authFlowFacadeSpy, initializeGoogle } = createComponent('register');
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<GoogleLoginResult>();
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(pending);
        authFlowFacadeSpy.register.mockReturnValueOnce(of('rateLimited'));
        fillRenderedRegistration(fixture);
        const register = authButton(host, 'button[type="submit"]', 'AUTH.REGISTER.REGISTER');

        requiredItem(initializeGoogle.mock.calls, 0)[0]('google-fixture');
        register.click();
        await waitForAsyncTasksAsync();
        fixture.detectChanges();

        expect(authFlowFacadeSpy.loginWithGoogle).toHaveBeenCalledOnce();
        expect(authFlowFacadeSpy.register).not.toHaveBeenCalled();
        expect(register.disabled).toBe(true);

        pending.next('unknown');
        pending.complete();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(register.disabled).toBe(false);
        });
        register.click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.querySelector('[role="alert"]')?.textContent).toContain('FORM_ERRORS.RATE_LIMITED');
        });
        expect(authFlowFacadeSpy.register).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ email: 'register@example.test' }));
    });
});

describe('AuthComponent pending form results after destruction', () => {
    it('leaves navigation to the current view when registration finishes after the old form closes', async () => {
        const { fixture, authFlowFacadeSpy, navigationServiceSpy, dialogRefSpy } = createComponent('register');
        const pending = new Subject<AuthRegisterResult>();
        authFlowFacadeSpy.register.mockReturnValueOnce(pending);
        fillRenderedRegistration(fixture);
        submitAuthForm(fixture.nativeElement as HTMLElement);
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.register).toHaveBeenCalledOnce();
        });

        fixture.destroy();
        pending.next('success');
        pending.complete();
        await waitForAsyncTasksAsync();

        expect(navigationServiceSpy.navigateToEmailVerificationPendingAsync).not.toHaveBeenCalled();
        expect(dialogRefSpy.close).not.toHaveBeenCalled();
    });

    it('does not navigate from the old account restoration prompt after it closes', async () => {
        const { fixture, authFlowFacadeSpy, navigationServiceSpy, dialogRefSpy } = createComponent('login');
        const pending = new Subject<boolean>();
        authFlowFacadeSpy.login.mockReturnValueOnce(of('accountDeleted'));
        authFlowFacadeSpy.restoreAccount.mockReturnValueOnce(pending);
        submitRenderedLogin(fixture);
        await waitForAsyncTasksAsync();
        fixture.detectChanges();
        authButton(fixture.nativeElement as HTMLElement, 'button', 'AUTH.LOGIN.RESTORE').click();
        expect(authFlowFacadeSpy.restoreAccount).toHaveBeenCalledOnce();

        fixture.destroy();
        pending.next(true);
        pending.complete();
        await waitForAsyncTasksAsync();

        expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
        expect(dialogRefSpy.close).not.toHaveBeenCalled();
    });

    it('does not start a countdown when a password reset response arrives after the form closes', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent('login', { initialPasswordReset: true });
        const pending = new Subject<AuthEmailRequestResult>();
        authFlowFacadeSpy.requestPasswordReset.mockReturnValueOnce(pending);
        enterAuthEmail(fixture, 'reset@example.test');
        submitAuthForm(fixture.nativeElement as HTMLElement);
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.requestPasswordReset).toHaveBeenCalledOnce();
        });
        const startInterval = vi.spyOn(window, 'setInterval').mockReturnValue(0);

        try {
            fixture.destroy();
            pending.next('success');
            pending.complete();
            await waitForAsyncTasksAsync();

            expect(startInterval).not.toHaveBeenCalled();
        } finally {
            startInterval.mockRestore();
        }
    });
});

describe('Sign-in responses after editing the submitted account', () => {
    it('keeps a revised email clear of the previous account restoration prompt', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent('login');
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<AuthLoginResult>();
        authFlowFacadeSpy.login.mockReturnValueOnce(pending);
        submitRenderedLogin(fixture);
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.login).toHaveBeenCalledOnce();
        });

        const email = loginInput(host, 'email');
        email.value = 'updated@example.test';
        email.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();

        pending.next('accountDeleted');
        pending.complete();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(email.value).toBe('updated@example.test');
        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(host.textContent).not.toContain('AUTH.LOGIN.RESTORE');
        expect(authFlowFacadeSpy.restoreAccount).not.toHaveBeenCalled();

        expect(authButton(host, 'button[type="submit"]', 'AUTH.LOGIN.LOGIN').disabled).toBe(false);
    });

    it('offers restoration when the delayed response still matches the submitted credentials', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent('login');
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<AuthLoginResult>();
        authFlowFacadeSpy.login.mockReturnValueOnce(pending);
        submitRenderedLogin(fixture);
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.login).toHaveBeenCalledOnce();
        });

        pending.next('accountDeleted');
        pending.complete();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.LOGIN.ACCOUNT_DELETED');
        expect(authButton(host, 'button', 'AUTH.LOGIN.RESTORE').disabled).toBe(false);
    });

    it('completes a successful sign-in while an email edit is still visible', async () => {
        const { fixture, authFlowFacadeSpy, navigationServiceSpy, dialogRefSpy } = createComponent('login');
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<AuthLoginResult>();
        authFlowFacadeSpy.login.mockReturnValueOnce(pending);
        submitRenderedLogin(fixture);
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.login).toHaveBeenCalledOnce();
        });

        const email = loginInput(host, 'email');
        email.value = 'updated@example.test';
        email.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();

        pending.next('success');
        pending.complete();
        await vi.waitFor(() => {
            expect(dialogRefSpy.close).toHaveBeenCalledOnce();
        });
        expect(navigationServiceSpy.navigateToReturnUrlAsync).toHaveBeenCalledOnce();
        expect(authFlowFacadeSpy.login).toHaveBeenCalledOnce();
    });
});

describe('Authentication errors after switching tabs', () => {
    it('keeps the registration panel free of a previous sign-in error', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent('login');
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<AuthLoginResult>();
        authFlowFacadeSpy.login.mockReturnValueOnce(pending);
        submitRenderedLogin(fixture);
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.login).toHaveBeenCalledOnce();
        });

        authButton(host, 'button[role="tab"]', 'AUTH.REGISTER.TITLE').click();
        fixture.detectChanges();
        pending.next('invalidCredentials');
        pending.complete();
        await waitForAsyncTasksAsync();
        fixture.detectChanges();

        expect(host.querySelector('fd-auth-register-form')).not.toBeNull();
        expect(host.querySelector('[role="alert"]')).toBeNull();
    });

    it('keeps a freshly reopened registration clear of an earlier rate limit message', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent('register');
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<AuthRegisterResult>();
        authFlowFacadeSpy.register.mockReturnValueOnce(pending);
        fillRenderedRegistration(fixture);
        submitAuthForm(host);
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.register).toHaveBeenCalledOnce();
        });

        authButton(host, 'button[role="tab"]', 'AUTH.LOGIN.TITLE').click();
        fixture.detectChanges();
        authButton(host, 'button[role="tab"]', 'AUTH.REGISTER.TITLE').click();
        fixture.detectChanges();
        pending.next('rateLimited');
        pending.complete();
        await waitForAsyncTasksAsync();
        fixture.detectChanges();

        expect(host.querySelector('fd-auth-register-form')).not.toBeNull();
        expect(loginInput(host, 'email').value).toBe('');
        expect(host.querySelector('[role="alert"]')).toBeNull();
    });

    it('keeps the registration panel clear when a previous account restoration fails', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent('login');
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<boolean>();
        authFlowFacadeSpy.login.mockReturnValueOnce(of('accountDeleted'));
        authFlowFacadeSpy.restoreAccount.mockReturnValueOnce(pending);
        submitRenderedLogin(fixture);
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.LOGIN.ACCOUNT_DELETED');
        });
        authButton(host, 'button', 'AUTH.LOGIN.RESTORE').click();
        expect(authFlowFacadeSpy.restoreAccount).toHaveBeenCalledOnce();

        authButton(host, 'button[role="tab"]', 'AUTH.REGISTER.TITLE').click();
        fixture.detectChanges();
        pending.next(false);
        pending.complete();
        await waitForAsyncTasksAsync();
        fixture.detectChanges();

        expect(host.querySelector('fd-auth-register-form')).not.toBeNull();
        expect(host.querySelector('[role="alert"]')).toBeNull();
    });
});

describe('Rendered authentication with a completed server response', () => {
    it.each([
        { outcome: 'accountMismatch', error: 'AUTH.CONFIRM.ACCOUNT_MISMATCH' },
        { outcome: 'accountDeleted', error: 'AUTH.LOGIN.ACCOUNT_DELETED' },
        { outcome: 'unknown', error: 'FORM_ERRORS.UNKNOWN' },
    ] satisfies Array<{ outcome: AuthLoginResult; error: string }>)(
        'shows $outcome when confirming a specific account without offering restoration',
        async ({ outcome, error }) => {
            const account = entityId<'user'>('expected-account');
            const { fixture, authFlowFacadeSpy, navigationServiceSpy } = createComponent('login', {
                confirmationUserId: account,
            });
            const host = fixture.nativeElement as HTMLElement;
            authFlowFacadeSpy.login.mockReturnValueOnce(of(outcome));
            submitRenderedLogin(fixture);
            await vi.waitFor(() => {
                fixture.detectChanges();
                expect(host.querySelector('[role="alert"]')?.textContent).toContain(error);
            });

            expect(authFlowFacadeSpy.login).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ email: 'user@example.test', expectedUserId: account }),
            );
            expect(host.textContent).not.toContain('AUTH.LOGIN.RESTORE');
            expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
        },
    );

    it('keeps registration details available to retry an unexpected failure', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent('register');
        const host = fixture.nativeElement as HTMLElement;
        authFlowFacadeSpy.register.mockReturnValueOnce(of('unknown'));
        fillRenderedRegistration(fixture);
        submitAuthForm(host);
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.querySelector('[role="alert"]')?.textContent).toContain('FORM_ERRORS.UNKNOWN');
        });

        expect(loginInput(host, 'email').value).toBe('register@example.test');
        expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
    });
});

describe('Completed registration during a tab change', () => {
    it('continues to verification after the server creates the account', async () => {
        const { fixture, authFlowFacadeSpy, navigationServiceSpy } = createComponent('register');
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<AuthRegisterResult>();
        authFlowFacadeSpy.register.mockReturnValueOnce(pending);
        fillRenderedRegistration(fixture);
        submitAuthForm(host);
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.register).toHaveBeenCalledOnce();
        });

        authButton(host, 'button[role="tab"]', 'AUTH.LOGIN.TITLE').click();
        fixture.detectChanges();
        expect(host.querySelector('fd-auth-login-form')).not.toBeNull();
        pending.next('success');
        pending.complete();

        await vi.waitFor(() => {
            expect(navigationServiceSpy.navigateToEmailVerificationPendingAsync).toHaveBeenCalledOnce();
        });
    });
});

describe('AuthComponent additional request ownership', () => {
    it.each([true, false])('does not open the profile when account linking finishes after dismissal (success=%s)', async linked => {
        const { fixture, authFlowFacadeSpy, initializeGoogle, navigationServiceSpy, dialogRefSpy } = createComponent('login');
        const pending = new Subject<boolean>();
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(of('accountLinkRequired'));
        authFlowFacadeSpy.login.mockReturnValueOnce(of('success'));
        authFlowFacadeSpy.linkGoogle.mockReturnValueOnce(pending);
        requiredItem(initializeGoogle.mock.calls, 0)[0]('google-fixture');
        fixture.detectChanges();

        submitRenderedLogin(fixture);
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.linkGoogle).toHaveBeenCalledExactlyOnceWith('google-fixture');
        });
        fixture.destroy();
        pending.next(linked);
        pending.complete();
        await waitForAsyncTasksAsync();

        expect(navigationServiceSpy.navigateToProfileAsync).not.toHaveBeenCalled();
        expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
        expect(dialogRefSpy.close).not.toHaveBeenCalled();
    });

    it('does not display a late reset error on the sign-in form after returning from password reset', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent('login');
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<AuthEmailRequestResult>();
        authFlowFacadeSpy.requestPasswordReset.mockReturnValueOnce(pending);
        enterAuthEmail(fixture, 'sign-in@example.test');
        authButton(host, 'button', 'AUTH.LOGIN.FORGOT_PASSWORD').click();
        fixture.detectChanges();
        submitAuthForm(host);
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.requestPasswordReset).toHaveBeenCalledOnce();
        });

        authButton(host, 'button', 'AUTH.RESET.BACK').click();
        fixture.detectChanges();
        pending.next('rateLimited');
        pending.complete();
        await waitForAsyncTasksAsync();
        fixture.detectChanges();

        expect(host.querySelector('fd-auth-login-form')).not.toBeNull();
        expect(loginInput(host, 'email').value).toBe('sign-in@example.test');
        expect(host.querySelector('[role="alert"]')).toBeNull();
    });

    it('keeps the accepted request cooldown without showing confirmation for a newly opened reset form', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent('login');
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<AuthEmailRequestResult>();
        authFlowFacadeSpy.requestPasswordReset.mockReturnValueOnce(pending);
        enterAuthEmail(fixture, 'original@example.test');
        authButton(host, 'button', 'AUTH.LOGIN.FORGOT_PASSWORD').click();
        fixture.detectChanges();
        submitAuthForm(host);
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.requestPasswordReset).toHaveBeenCalledOnce();
        });

        authButton(host, 'button', 'AUTH.RESET.BACK').click();
        fixture.detectChanges();
        enterAuthEmail(fixture, 'another@example.test');
        authButton(host, 'button', 'AUTH.LOGIN.FORGOT_PASSWORD').click();
        fixture.detectChanges();
        pending.next('success');
        pending.complete();
        await waitForAsyncTasksAsync();
        fixture.detectChanges();

        expect(loginInput(host, 'email').value).toBe('another@example.test');
        expect(host.textContent).not.toContain('AUTH.RESET.SENT');
        expect(host.textContent).toContain('AUTH.RESET.RESEND_COOLDOWN');
    });
});

describe('Google response during a submitted password form', () => {
    it.each(['login', 'register'] as const)('keeps the pending %s in control and allows Google afterward', async mode => {
        const { fixture, authFlowFacadeSpy, initializeGoogle, navigationServiceSpy } = createComponent(mode);
        const host = fixture.nativeElement as HTMLElement;
        const submitted = authFlowFacadeSpy[mode];
        const pending = new Subject<'unknown'>();
        submitted.mockReturnValueOnce(pending);
        authFlowFacadeSpy.loginWithGoogle.mockReturnValue(of('unknown'));

        if (mode === 'login') {
            submitRenderedLogin(fixture);
        } else {
            fillRenderedRegistration(fixture);
            submitAuthForm(host);
        }
        fixture.detectChanges();
        expect(submitted).toHaveBeenCalledOnce();
        const submitButton = host.querySelector<HTMLButtonElement>('button[type="submit"]');
        expect(submitButton?.disabled).toBe(true);

        const receiveGoogleCredential = requiredItem(initializeGoogle.mock.calls, 0)[0];
        receiveGoogleCredential('google-fixture-while-busy');
        fixture.detectChanges();
        expect(submitButton?.disabled).toBe(true);
        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(authFlowFacadeSpy.loginWithGoogle).not.toHaveBeenCalled();

        pending.next('unknown');
        pending.complete();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(submitButton?.disabled).toBe(false);
            expect(host.querySelector('[role="alert"]')?.textContent).toContain('FORM_ERRORS.UNKNOWN');
        });

        receiveGoogleCredential('google-fixture-after-request');
        fixture.detectChanges();
        expect(authFlowFacadeSpy.loginWithGoogle).toHaveBeenCalledExactlyOnceWith({
            credential: 'google-fixture-after-request',
            expectedUserId: undefined,
            rememberMe: true,
        });
        expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
    });
});

describe('Reselecting the active authentication tab', () => {
    it.each([
        { mode: 'login', label: 'AUTH.LOGIN.TITLE' },
        { mode: 'register', label: 'AUTH.REGISTER.TITLE' },
    ] as const)('preserves the draft in the active $mode tab', ({ mode, label }) => {
        const { fixture, authFlowFacadeSpy, routerSpy } = createComponent(mode);
        const host = fixture.nativeElement as HTMLElement;
        const tab = authButton(host, 'button[role="tab"]', label);
        enterAuthEmail(fixture, 'draft@example.test');
        expect(tab.getAttribute('aria-selected')).toBe('true');

        tab.click();
        fixture.detectChanges();

        expect(tab.getAttribute('aria-selected')).toBe('true');
        expect(loginInput(host, 'email').value).toBe('draft@example.test');
        expect(authFlowFacadeSpy[mode]).not.toHaveBeenCalled();
        expect(routerSpy.navigate).not.toHaveBeenCalled();
    });
});

describe('Password reset from an autofilled login', () => {
    it('prefills password reset once when the autofilled login control is activated twice before redraw', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent('login');
        const host = fixture.nativeElement as HTMLElement;
        enterAuthEmail(fixture, 'previous-address@example.test');

        const autofilledAddress = 'autofilled-address@example.test';
        const loginEmail = loginInput(host, 'email');
        loginEmail.value = autofilledAddress;
        authFlowFacadeSpy.requestPasswordReset.mockReturnValueOnce(of('success'));
        const forgotPassword = authButton(host, 'button', 'AUTH.LOGIN.FORGOT_PASSWORD');
        forgotPassword.click();
        loginEmail.value = 'later-autofilled-address@example.test';
        expect(forgotPassword.isConnected).toBe(true);
        expect(forgotPassword.disabled).toBe(false);
        forgotPassword.click();
        fixture.detectChanges();

        expect(host.querySelector('fd-auth-password-reset-form')).not.toBeNull();
        expect(loginInput(host, 'email').value).toBe(autofilledAddress);
        authButton(host, 'button[type="submit"]', 'AUTH.RESET.SEND').click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.textContent).toContain('AUTH.RESET.SENT');
        });
        expect(authFlowFacadeSpy.requestPasswordReset).toHaveBeenCalledExactlyOnceWith({ email: autofilledAddress });
        expect(authFlowFacadeSpy.login).not.toHaveBeenCalled();
    });
});

describe('Rendered password reset validation and retry', () => {
    it('focuses an invalid address and sends only one request at a time through a failed retry', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent('login');
        const host = fixture.nativeElement as HTMLElement;
        authButton(host, 'button', 'AUTH.LOGIN.FORGOT_PASSWORD').click();
        fixture.detectChanges();
        const email = loginInput(host, 'email');
        const send = authButton(host, 'button[type="submit"]', 'AUTH.RESET.SEND');
        enterAuthEmail(fixture, 'missing-at-symbol');
        send.click();
        fixture.detectChanges();
        expect(email.getAttribute('aria-invalid')).toBe('true');
        expect(document.activeElement).toBe(email);
        expect(authFlowFacadeSpy.requestPasswordReset).not.toHaveBeenCalled();

        const pending = new Subject<AuthEmailRequestResult>();
        authFlowFacadeSpy.requestPasswordReset.mockReturnValueOnce(pending).mockReturnValueOnce(of('success'));
        enterAuthEmail(fixture, 'reader@example.test');
        send.click();
        fixture.detectChanges();
        expect(send.disabled).toBe(true);
        send.click();
        expect(authFlowFacadeSpy.requestPasswordReset).toHaveBeenCalledExactlyOnceWith({ email: 'reader@example.test' });

        pending.next('unknown');
        pending.complete();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(send.disabled).toBe(false);
            expect(host.querySelector('[role="alert"]')?.textContent).toContain('FORM_ERRORS.UNKNOWN');
        });
        expect(email.value).toBe('reader@example.test');
        send.click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.textContent).toContain('AUTH.RESET.SENT');
        });
        expect(authFlowFacadeSpy.requestPasswordReset.mock.calls).toEqual([
            [{ email: 'reader@example.test' }],
            [{ email: 'reader@example.test' }],
        ]);
        expect(send.disabled).toBe(true);
        expect(host.querySelector('[role="alert"]')).toBeNull();
    });
});

function fillRenderedRegistration(fixture: ComponentFixture<AuthComponent>): void {
    const host = fixture.nativeElement as HTMLElement;
    enterAuthEmail(fixture, 'register@example.test');
    const password = loginInput(host, 'password');
    password.value = 'fixture-registration-password';
    password.dispatchEvent(new Event('input', { bubbles: true }));
    const consent = host.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (consent === null) {
        throw new Error('Expected the rendered registration consent control');
    }
    consent.click();
    fixture.detectChanges();
}

function enterAuthEmail(fixture: ComponentFixture<AuthComponent>, value: string): void {
    const email = loginInput(fixture.nativeElement as HTMLElement, 'email');
    email.value = value;
    email.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
}

function authButton(host: HTMLElement, selector: string, label: string): HTMLButtonElement {
    const control = [...host.querySelectorAll<HTMLButtonElement>(selector)].find(button => button.textContent.trim() === label);
    if (control === undefined) {
        throw new Error(`Expected the rendered auth action ${label}`);
    }
    return control;
}

function submitAuthForm(host: HTMLElement): void {
    const form = host.querySelector('form');
    if (form === null) {
        throw new Error('Expected a rendered auth form');
    }
    form.requestSubmit();
}

function submitRenderedLogin(fixture: ComponentFixture<AuthComponent>): void {
    const host = fixture.nativeElement as HTMLElement;
    const email = loginInput(host, 'email');
    const password = loginInput(host, 'password');
    email.value = 'user@example.test';
    email.dispatchEvent(new Event('input', { bubbles: true }));
    password.value = 'fixture-password';
    password.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    const form = host.querySelector('form');
    if (form === null) {
        throw new Error('Expected the rendered sign-in form');
    }
    form.requestSubmit();
}

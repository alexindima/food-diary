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
import { BrowserWindowService } from '../../../../shared/platform/browser-window.service';
import { type QuickSignIn, SignInPreferenceService } from '../../lib/sign-in-preference.service';
import { TelegramAuthFacade } from '../../lib/telegram-auth.facade';
import { AuthComponent } from './auth';
import { type AuthEmailRequestResult, AuthFlowFacade, type AuthLoginResult, type GoogleLoginResult } from './auth-lib/auth-flow.facade';
import { AuthGoogleManager } from './auth-lib/auth-google.manager';

const PASSWORD_CONTRACT_MAX_LENGTH = 256;

type AuthComponentTestContext = {
    remember: Mock<SignInPreferenceService['remember']>;
    authFlowFacadeSpy: {
        login: ReturnType<typeof vi.fn>;
        requestEmailLoginCode: Mock<AuthFlowFacade['requestEmailLoginCode']>;
        loginWithEmailCode: Mock<AuthFlowFacade['loginWithEmailCode']>;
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
    startGoogle: Mock<AuthGoogleManager['start']>;
    navigationServiceSpy: {
        navigateToEmailVerificationPendingAsync: ReturnType<typeof vi.fn>;
        navigateToRequiredPasswordChangeAsync: ReturnType<typeof vi.fn>;
        navigateToReturnUrlAsync: ReturnType<typeof vi.fn>;
    };
    routerSpy: { navigate: ReturnType<typeof vi.fn> };
    dialogRefSpy: { close: ReturnType<typeof vi.fn> };
};

type AuthFixtureOptions = {
    preferred?: QuickSignIn;
    authenticated?: Signal<boolean>;
    location?: Pick<Location, 'origin' | 'assign'>;
    passkeys?: Partial<PasskeyBrowserService>;
    facebook?: Partial<FacebookAuthorizationService>;
    google?: Partial<Pick<AuthGoogleManager, 'ready' | 'busy' | 'preparing' | 'usesAuthorizationCode'>>;
};

function createAuthFlowSpy(): AuthComponentTestContext['authFlowFacadeSpy'] {
    return {
        login: vi.fn(),
        requestEmailLoginCode: vi.fn<AuthFlowFacade['requestEmailLoginCode']>().mockReturnValue(of('success')),
        loginWithEmailCode: vi.fn<AuthFlowFacade['loginWithEmailCode']>().mockReturnValue(of('success')),
        requestPasswordReset: vi.fn(),
        restoreAccount: vi.fn(),
        loginWithGoogle: vi.fn(),
        getPasskeyLoginOptions: vi.fn().mockReturnValue(of({ state: 'attempt', optionsJson: '{}' })),
        loginWithPasskey: vi.fn().mockReturnValue(of('success')),
        linkGoogle: vi.fn(),
    };
}

function configureTelegram(): void {
    TestBed.overrideProvider(TelegramAuthFacade, {
        useValue: {
            configuration: signal({ loginEnabled: true, registrationEnabled: true, oidcEnabled: true }),
            loadConfigurationAsync: vi.fn().mockResolvedValue(undefined),
        },
    });
}

function createComponent(
    mode: 'login' | 'register' = 'login',
    inputs: Record<string, unknown> = {},
    { authenticated = signal(false), location, passkeys, facebook, google, preferred }: AuthFixtureOptions = {},
): AuthComponentTestContext {
    const authFlowFacadeSpy = createAuthFlowSpy();
    const remember = vi.fn<SignInPreferenceService['remember']>();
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
    };
    const routerSpy = { navigate: vi.fn().mockResolvedValue(true) };
    const dialogRefSpy = { close: vi.fn() };
    const initializeGoogle = vi.fn<AuthGoogleManager['initializeAsync']>().mockResolvedValue(undefined);
    const startGoogle = vi.fn<AuthGoogleManager['start']>();
    const googleManagerSpy = {
        ready: signal(false),
        preparing: signal(false),
        busy: signal(false),
        usesAuthorizationCode: signal(false),
        ...google,
        initializeAsync: initializeGoogle,
        start: startGoogle,
    };

    TestBed.configureTestingModule({
        imports: [AuthComponent],
        providers: [
            provideTranslateTesting(),
            { provide: SignInPreferenceService, useValue: { read: (): QuickSignIn | null => preferred ?? null, remember } },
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
    configureTelegram();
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
        remember,
        authFlowFacadeSpy,
        authServiceSpy,
        initializeGoogle,
        startGoogle,
        component: fixture.componentInstance,
        fixture,
        navigationServiceSpy,
        routerSpy,
        dialogRefSpy,
    };
}

beforeEach(() => {
    TestBed.resetTestingModule();
    sessionStorage.removeItem('fd.auth.pendingEmail');
});

function loginInput(element: HTMLElement, type: 'email' | 'password'): HTMLInputElement {
    const input = element.querySelector<HTMLInputElement>(`input[type="${type}"]`);
    if (input === null) {
        throw new Error(`The rendered login ${type} input is missing.`);
    }
    return input;
}

describe('Signing in to an existing account', () => {
    it('restores the linking code on reload without resending or allowing registration', async () => {
        const pending = { address: 'reader@example.test', sentAt: Date.now(), existingAccountOnly: true, linking: true };
        sessionStorage.setItem('fd.auth.pendingEmail', JSON.stringify(pending));
        const { fixture, authFlowFacadeSpy } = createComponent('login', {
            existingAccountSignIn: true,
            inlineSignIn: true,
            hideTelegram: true,
        });
        const host = fixture.nativeElement as HTMLElement;
        await fixture.whenStable();
        fixture.detectChanges();
        expect(emailCodeInput(host, '#auth-email-code').value).toBe('');
        expect(host.textContent).toContain(pending.address);
        expect(authFlowFacadeSpy.requestEmailLoginCode).not.toHaveBeenCalled();
        expect(JSON.parse(sessionStorage.getItem('fd.auth.pendingEmail') ?? 'null')).toEqual(pending);
        enterCode(host, '003456');
        expect(authFlowFacadeSpy.loginWithEmailCode).toHaveBeenCalledExactlyOnceWith({
            email: pending.address,
            code: '003456',
            existingAccountOnly: true,
            rememberMe: true,
        });
    });

    it('returns from inline password entry to the email field before sending a code without an address', () => {
        const { fixture, authFlowFacadeSpy } = createComponent('login', {
            inlineSignIn: true,
            existingAccountSignIn: true,
            hideTelegram: true,
        });
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('#current-password')).toBeInstanceOf(HTMLInputElement);
        expect(host.querySelector('fd-auth-providers .auth__divider')).toBeNull();
        action(host, 'email-code-entry').click();
        fixture.detectChanges();
        expect(host.querySelector('#current-password')).toBeNull();
        expect(loginInput(host, 'email').value).toBe('');
        expect(authFlowFacadeSpy.requestEmailLoginCode).not.toHaveBeenCalled();
    });
});

describe('Returning to Food Diary', () => {
    it('offers the last successful method once and restores the email form on request', async () => {
        const { fixture, remember } = createComponent('login', {}, { preferred: 'google', google: { ready: signal(true) } });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelectorAll('[data-testid="google-login"]')).toHaveLength(1);
        expect(action(host, 'google-login').textContent).toContain('AUTH.ENTRY.LAST_METHOD');
        expect(host.querySelector('input[type=email]')).toBeNull();
        action(host, 'email-login').click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(loginInput(host, 'email').value).toBe('');
        expect(host.querySelector('[data-testid="email-login"]')).toBeNull();
        expect(remember).not.toHaveBeenCalled();
    });
    it('opens both credential fields when choosing a password from quick sign-in', async () => {
        const { fixture } = createComponent('login', {}, { preferred: 'facebook', facebook: { enabled: () => of(true) } });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        action(host, 'auth-other-methods').click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(loginInput(host, 'email').closest('[hidden]')).toBeNull();
        expect(loginInput(host, 'password').value).toBe('');
        action(host, 'auth-other-methods').click();
        fixture.detectChanges();
        expect(action(host, 'facebook-login').textContent).toContain('AUTH.ENTRY.LAST_METHOD');
    });
    it('leaves an email in progress intact if the remembered provider becomes available late', () => {
        const ready = signal(false);
        const { fixture } = createComponent('login', {}, { preferred: 'google', google: { ready } });
        const host = fixture.nativeElement as HTMLElement;
        const email = loginInput(host, 'email');
        enterAuthEmail(fixture, 'hello@example.test');
        ready.set(true);
        fixture.detectChanges();
        expect(loginInput(host, 'email')).toBe(email);
        expect(email.value).toBe('hello@example.test');
    });
    it('opens registration with an email field even when a provider is remembered', () => {
        const { fixture } = createComponent('register', {}, { preferred: 'telegram' });
        fixture.detectChanges();
        expect(loginInput(fixture.nativeElement as HTMLElement, 'email').value).toBe('');
    });
});

describe('Facebook sign-in', () => {
    it.each(['login', 'register'] as const)('starts the %s flow with the local destination', mode => {
        const start = vi.fn<FacebookAuthorizationService['start']>().mockReturnValue(of(undefined));
        const facebook = { enabled: vi.fn().mockReturnValue(of(true)), start };
        const { fixture, component } = createComponent(mode, { initialReturnUrl: '/products' }, { facebook });
        fixture.detectChanges();
        const button = action(fixture.nativeElement as HTMLElement, 'facebook-login');
        expect(button.getAttribute('aria-label')).toBe('AUTH.FACEBOOK.CONTINUE');
        expect(button.textContent).toContain('AUTH.ENTRY.FACEBOOK');
        button.click();
        expect(start).toHaveBeenCalledWith({ rememberMe: true, returnUrl: '/products' });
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

describe('AuthComponent entry points', () => {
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

    it.each(['login', 'register'] as const)('opens the same email-first flow for %s with legal links and no checkbox', mode => {
        const { fixture, authFlowFacadeSpy } = createComponent(mode);
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('fd-auth-email-code-form')).toBeInstanceOf(HTMLElement);
        expect(loginInput(host, 'email').id).toBe('auth-login-email');
        expect(host.querySelector('input[type="password"], input[type="checkbox"], [role="tab"]')).toBeNull();
        expect(host.querySelector('a[href$="/terms-of-service"]')).toBeInstanceOf(HTMLAnchorElement);
        expect(host.querySelector('a[href$="/privacy-policy"]')).toBeInstanceOf(HTMLAnchorElement);
        expect(host.textContent).toContain('AUTH.ENTRY.ACCEPT');
        expect(authFlowFacadeSpy.requestEmailLoginCode).not.toHaveBeenCalled();
        expect(authFlowFacadeSpy.login).not.toHaveBeenCalled();
    });

    it.each(['auth-change-email', 'auth-other-methods'])(
        'opens password sign-in without sending a code and clears the password upon %s',
        back => {
            const { fixture, authFlowFacadeSpy, routerSpy } = createComponent();
            const host = fixture.nativeElement as HTMLElement;
            const address = 'draft@example.test';
            openPasswordStep(fixture, address);
            expect(loginInput(host, 'email').value).toBe(address);
            expect(host.querySelector('input[type="checkbox"]')).toBeNull();
            expect(host.textContent).not.toContain('AUTH.ENTRY.ACCEPT');
            expect(host.querySelector('a[href$="/terms-of-service"]')).toBeInstanceOf(HTMLAnchorElement);
            expect(host.querySelector('a[href$="/privacy-policy"]')).toBeInstanceOf(HTMLAnchorElement);
            const password = loginInput(host, 'password');
            password.value = 'sample-password';
            password.dispatchEvent(new Event('input', { bubbles: true }));
            fixture.detectChanges();
            action(host, back).click();
            fixture.detectChanges();
            expect(loginInput(host, 'email').value).toBe(address);
            expect(host.querySelector('input[type="password"]')).toBeNull();

            openPasswordStep(fixture, 'updated@example.test');
            expect(loginInput(host, 'password').value).toBe('');
            expect(loginInput(host, 'email').value).toBe('updated@example.test');
            expect(authFlowFacadeSpy.login).not.toHaveBeenCalled();
            expect(authFlowFacadeSpy.requestEmailLoginCode).not.toHaveBeenCalled();
            expect(routerSpy.navigate).not.toHaveBeenCalled();
        },
    );
});

function passkeyButton(host: HTMLElement): HTMLButtonElement {
    const control = host.querySelector('fd-auth-passkey-login button');
    if (!(control instanceof HTMLButtonElement)) {
        throw new Error('Passkey action missing');
    }
    return control;
}

const proof = { state: 'attempt', credentialJson: 'signed' };

describe('Google entry button', () => {
    it('keeps email first as providers become available and waits for an explicit Google click', () => {
        const ready = signal(false);
        const { fixture, startGoogle, authFlowFacadeSpy } = createComponent(
            'login',
            {},
            {
                google: { ready },
                facebook: { enabled: vi.fn().mockReturnValue(of(true)) },
                passkeys: { isSupported: () => true, supportsAutofillAsync: vi.fn().mockResolvedValue(false) },
            },
        );
        const host = fixture.nativeElement as HTMLElement;
        const email = loginInput(host, 'email');
        expect(host.ownerDocument.activeElement).not.toBe(email);
        expect(host.querySelector('[data-testid="google-login"]')).toBeNull();
        enterAuthEmail(fixture, 'draft@example.test');
        ready.set(true);
        fixture.detectChanges();
        expect(loginInput(host, 'email')).toBe(email);
        expect(email.value).toBe('draft@example.test');
        expect([...host.querySelectorAll('button')].map(button => button.textContent.trim())).toEqual([
            'AUTH.EMAIL_CODE.SEND',
            'AUTH.ENTRY.PASSWORD',
            'AUTH.ENTRY.GOOGLE',
            'AUTH.ENTRY.TELEGRAM',
            'AUTH.ENTRY.FACEBOOK',
            expect.stringContaining('AUTH.ENTRY.PASSKEY'),
        ]);
        const button = action(host, 'google-login');
        expect(button.getAttribute('aria-label')).toBe('AUTH.GOOGLE.CONTINUE');
        expect(button.querySelector('svg')).toBeInstanceOf(SVGSVGElement);
        expect(button.className).toBe(action(host, 'facebook-login').className);
        expect(startGoogle).not.toHaveBeenCalled();
        button.click();
        expect(startGoogle).toHaveBeenCalledOnce();
        expect(authFlowFacadeSpy.loginWithGoogle).not.toHaveBeenCalled();
        expect(authFlowFacadeSpy.requestEmailLoginCode).not.toHaveBeenCalled();
    });
});

describe('Google provider availability', () => {
    it('keeps email and password usable while only Google is loading', () => {
        const preparing = signal(true);
        const { fixture, startGoogle } = createComponent('login', {}, { google: { ready: signal(true), preparing } });
        const host = fixture.nativeElement as HTMLElement;
        const google = action(host, 'google-login');
        expect(google.disabled).toBe(true);
        google.click();
        expect(startGoogle).not.toHaveBeenCalled();
        expect(action(host, 'email-code-entry').disabled).toBe(false);
        expect(action(host, 'password-entry').disabled).toBe(false);
        preparing.set(false);
        fixture.detectChanges();
        expect(google.disabled).toBe(false);
        google.click();
        expect(startGoogle).toHaveBeenCalledOnce();
    });

    it('prevents competing actions during the Google prompt, releases them on failure and allows retry', () => {
        const busy = signal(false);
        const { fixture, initializeGoogle, startGoogle, routerSpy, authFlowFacadeSpy } = createComponent(
            'login',
            {},
            { google: { ready: signal(true), busy } },
        );
        const host = fixture.nativeElement as HTMLElement;
        enterAuthEmail(fixture, 'draft@example.test');
        const button = action(host, 'google-login');
        button.click();
        busy.set(true);
        button.click();
        fixture.debugElement.query(By.css('fd-auth-providers')).triggerEventHandler('telegramSelected');
        fixture.detectChanges();
        expect(startGoogle).toHaveBeenCalledOnce();
        expect(routerSpy.navigate).not.toHaveBeenCalled();
        expect(button.disabled).toBe(true);
        expect(action(host, 'email-code-entry').disabled).toBe(true);
        expect(action(host, 'password-entry').disabled).toBe(true);
        busy.set(false);
        requiredItem(initializeGoogle.mock.calls, 0)[1]();
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.GOOGLE.UNAVAILABLE');
        expect(button.disabled).toBe(false);
        expect(action(host, 'email-code-entry').disabled).toBe(false);
        expect(loginInput(host, 'email').value).toBe('draft@example.test');
        button.click();
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(startGoogle).toHaveBeenCalledTimes(2);
        expect(authFlowFacadeSpy.loginWithGoogle).not.toHaveBeenCalled();
    });
});

describe('AuthComponent Google response', () => {
    it('reveals the current provider failure after a previous email request failed', async () => {
        const { fixture, initializeGoogle, authFlowFacadeSpy } = createComponent('login', {}, { google: { ready: signal(true) } });
        authFlowFacadeSpy.requestEmailLoginCode.mockReturnValueOnce(of('rateLimited'));
        const host = fixture.nativeElement as HTMLElement;
        enterAuthEmail(fixture, 'draft@example.test');
        action(host, 'email-code-entry').click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('FORM_ERRORS.RATE_LIMITED');
        action(host, 'google-login').click();
        requiredItem(initializeGoogle.mock.calls, 0)[1]();
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.GOOGLE.UNAVAILABLE');
    });

    it.each([true, false])('marks only authorization codes in the Google request (code flow %s)', usesCode => {
        const busy = signal(false);
        const { fixture, initializeGoogle, authFlowFacadeSpy } = createComponent(
            'login',
            {},
            { google: { ready: signal(true), busy, usesAuthorizationCode: signal(usesCode) } },
        );
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(of('unknown'));
        action(fixture.nativeElement as HTMLElement, 'google-login').click();
        busy.set(true);
        fixture.detectChanges();
        busy.set(false);
        requiredItem(initializeGoogle.mock.calls, 0)[0]('google-fixture');
        expect(authFlowFacadeSpy.loginWithGoogle).toHaveBeenCalledExactlyOnceWith({
            credential: 'google-fixture',
            ...(usesCode ? { authorizationCode: true } : {}),
            rememberMe: true,
            expectedUserId: undefined,
        });
    });
});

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

describe('Returning to sign-in methods', () => {
    it.each(['password-entry', 'email-code-entry'])('restores all choices and keeps the address after %s', async step => {
        const { fixture, authFlowFacadeSpy } = createComponent('login', {}, { google: { ready: signal(true) } });
        const host = fixture.nativeElement as HTMLElement;
        enterAuthEmail(fixture, 'reader@example.test');
        action(host, step).click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.querySelector('[data-testid="google-login"]')).toBeNull();
        action(host, 'auth-other-methods').click();
        fixture.detectChanges();
        expect(action(host, 'google-login').disabled).toBe(false);
        expect(host.ownerDocument.activeElement).toBe(host.querySelector('.auth'));
        expect(loginInput(host, 'email').value).toBe('reader@example.test');
        expect(authFlowFacadeSpy.requestEmailLoginCode).toHaveBeenCalledTimes(step === 'email-code-entry' ? 1 : 0);
    });
});

describe('Passkey sign-in', () => {
    it('interrupts autofill on explicit sign-in and navigates only once without password validation', async () => {
        const pending = new Subject<{ state: string; credentialJson: string }>();
        const signInAsync = vi
            .fn<PasskeyBrowserService['signInAsync']>()
            .mockReturnValueOnce(firstValueFrom(pending))
            .mockResolvedValue(proof);
        const { fixture, navigationServiceSpy, authFlowFacadeSpy } = createComponent(
            'login',
            { initialReturnUrl: '/dashboard' },
            {
                passkeys: { isSupported: () => true, supportsAutofillAsync: vi.fn().mockResolvedValue(true), signInAsync },
            },
        );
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
        expect(authFlowFacadeSpy.loginWithPasskey).toHaveBeenCalledExactlyOnceWith({ ...proof, expectedUserId, rememberMe: true });
        expect(passkeyButton(host).disabled).toBe(false);
        expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
    });

    it('ignores duplicate selections while verification runs and keeps password sign-in available after failure', async () => {
        const { fixture, result, authFlowFacadeSpy } = startVerification();
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.loginWithPasskey).toHaveBeenCalledOnce();
        });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(passkeyButton(host).disabled).toBe(true);
        fixture.componentInstance['onPasskey'](proof);
        expect(authFlowFacadeSpy.loginWithPasskey).toHaveBeenCalledOnce();
        expect(action(host, 'password-entry').disabled).toBe(true);
        result.next('rateLimited');
        result.complete();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.textContent).toContain('FORM_ERRORS.RATE_LIMITED');
        expect(action(host, 'password-entry').disabled).toBe(false);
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
        expect(action(host, 'email-code-entry').disabled).toBe(false);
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
        const { authFlowFacadeSpy, component, fixture } = createPasswordComponent('user@example.com');
        const element = fixture.nativeElement as HTMLElement;
        component['loginModel'].set({ email: 'user@example.com', password: 'password123' });
        fixture.detectChanges();
        await fixture.whenStable();
        authFlowFacadeSpy.login.mockReturnValue(of(result));

        await submit(component['loginForm']);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(authFlowFacadeSpy.login).toHaveBeenCalledExactlyOnceWith({
            email: 'user@example.com',
            password: 'password123',
            rememberMe: true,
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
        const { authFlowFacadeSpy, fixture } = createComponent('login', { hideTelegram: true });
        const element = fixture.nativeElement as HTMLElement;
        loginInput(element, 'email').value = 'autofilled@example.com';
        loginInput(element, 'password').value = 'autofilled-password123';
        authFlowFacadeSpy.login.mockReturnValue(of(result));

        authButton(element, 'button[type="submit"]', 'AUTH.LOGIN.LOGIN').click();
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.login).toHaveBeenCalledExactlyOnceWith({
                email: 'autofilled@example.com',
                password: 'autofilled-password123',
                rememberMe: true,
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
        const { authFlowFacadeSpy, component, fixture } = createPasswordComponent();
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
        const credentials = { email: email.value, password: password.value };
        const restore = authButton(host, 'button', 'AUTH.LOGIN.RESTORE');

        restore.click();
        fixture.detectChanges();

        expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.LOGIN.RESTORE_ERROR');
        expect(restore.isConnected).toBe(true);
        expect(restore.disabled).toBe(false);
        expect(email.value).toBe(credentials.email);
        expect(password.value).toBe(credentials.password);
        expect(authFlowFacadeSpy.restoreAccount).toHaveBeenCalledExactlyOnceWith(credentials, true);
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
    it.each(['login', 'register'] as const)('offers code and password after an unlinked Google choice from %s', mode => {
        const { fixture, component, authFlowFacadeSpy, initializeGoogle, navigationServiceSpy } = createComponent(mode);
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(of('accountLinkRequired'));
        requiredItem(initializeGoogle.mock.calls, 0)[0]('google-credential');
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(component['googleLinkRequired']()).toBe(true);
        expect(host.textContent).toContain('AUTH.GOOGLE.LINK_REQUIRED_DESCRIPTION');
        expect(action(host, 'email-code-entry').disabled).toBe(false);
        expect(action(host, 'password-entry').disabled).toBe(false);
        expect(authFlowFacadeSpy.linkGoogle).not.toHaveBeenCalled();
        expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
    });

    it.each(['password', 'code'] as const)('opens security for explicit linking after authenticating with %s', async method => {
        const { fixture, authFlowFacadeSpy, initializeGoogle, navigationServiceSpy, dialogRefSpy } = createComponent('register', {
            initialReturnUrl: '/products',
        });
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(of('accountLinkRequired'));
        requiredItem(initializeGoogle.mock.calls, 0)[0]('google-fixture');
        fixture.detectChanges();
        if (method === 'password') {
            authFlowFacadeSpy.login.mockReturnValueOnce(of('success'));
            openPasswordStep(fixture);
            submitRenderedLogin(fixture);
        } else {
            const host = await requestCodeAsync(fixture);
            enterCode(host, '123456');
        }
        await vi.waitFor(() => {
            expect(navigationServiceSpy.navigateToReturnUrlAsync).toHaveBeenCalledExactlyOnceWith('/profile?section=security');
            expect(dialogRefSpy.close).toHaveBeenCalledOnce();
        });
        expect(authFlowFacadeSpy.linkGoogle).not.toHaveBeenCalled();
    });

    it('preserves passkeys after a Google conflict and still prioritizes required password changes', async () => {
        const { fixture, authServiceSpy, authFlowFacadeSpy, initializeGoogle, navigationServiceSpy } = createComponent(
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
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(of('accountLinkRequired'));
        requiredItem(initializeGoogle.mock.calls, 0)[0]('google-fixture');
        fixture.detectChanges();
        authServiceSpy.mustChangePassword.mockReturnValue(true);
        passkeyButton(fixture.nativeElement as HTMLElement).click();
        await vi.waitFor(() => {
            expect(navigationServiceSpy.navigateToRequiredPasswordChangeAsync).toHaveBeenCalledExactlyOnceWith('/profile?section=security');
        });
        expect(authFlowFacadeSpy.linkGoogle).not.toHaveBeenCalled();
        expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
    });
});

describe('AuthComponent rendered Google confirmation', () => {
    it.each([{ initialAdminReturnUrl: '/admin' }, { inlineSignIn: true }, { hideTelegram: true }])(
        'explains a missing Google link in a restricted login without changing its destination %o',
        inputs => {
            const { fixture, authFlowFacadeSpy, initializeGoogle, navigationServiceSpy } = createComponent('login', inputs);
            authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(of('accountLinkRequired'));
            requiredItem(initializeGoogle.mock.calls, 0)[0]('unlinked-google');
            fixture.detectChanges();
            const host = fixture.nativeElement as HTMLElement;
            expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.GOOGLE.LINK_REQUIRED_ACTION');
            expect(loginInput(host, 'password')).toBeInstanceOf(HTMLInputElement);
            expect(host.querySelector('[data-testid="email-code-entry"]')).toBeNull();
            expect(authFlowFacadeSpy.linkGoogle).not.toHaveBeenCalled();
            expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
        },
    );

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
            const { remember, fixture, authFlowFacadeSpy, authServiceSpy, initializeGoogle, navigationServiceSpy } = createComponent(
                'login',
                {
                    initialReturnUrl: '/profile?tab=security',
                    inlineSignIn: inline,
                },
            );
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
            if (destination === 'password') {
                expect(navigationServiceSpy.navigateToRequiredPasswordChangeAsync).toHaveBeenCalledWith('/profile?tab=security');
            }
            if (destination === 'email') {
                expect(navigationServiceSpy.navigateToEmailVerificationPendingAsync).toHaveBeenCalledWith({
                    autoResend: true,
                    returnUrl: '/profile?tab=security',
                });
            }
            if (inline) {
                expect(remember).not.toHaveBeenCalled();
            } else {
                expect(remember).toHaveBeenCalledExactlyOnceWith('google');
            }
            expect(signedIn).toHaveBeenCalledTimes(Number(inline));
            expect(navigationServiceSpy.navigateToReturnUrlAsync).toHaveBeenCalledTimes(Number(destination === 'return'));
            if (destination === 'return') {
                expect(navigationServiceSpy.navigateToReturnUrlAsync).toHaveBeenCalledWith('/profile?tab=security');
            }
        },
    );
});

describe('AuthComponent pending Google requests', () => {
    it.each(['unknown', 'accountMismatch', 'accountLinkRequired'] as const)('ignores a late Google %s after dismissal', async result => {
        const { fixture, component, initializeGoogle, authFlowFacadeSpy, navigationServiceSpy } = createComponent('register');
        const pending = new Subject<GoogleLoginResult>();
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(pending);
        const receive = requiredItem(initializeGoogle.mock.calls, 0)[0];
        receive('first-credential');
        receive('duplicate-credential');
        expect(authFlowFacadeSpy.loginWithGoogle).toHaveBeenCalledOnce();
        fixture.destroy();
        pending.next(result);
        pending.complete();
        await waitForAsyncTasksAsync();
        expect(component['googleLinkRequired']()).toBe(false);
        expect(component['globalError']()).toBeNull();
        expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
        expect(authFlowFacadeSpy.linkGoogle).not.toHaveBeenCalled();
    });

    it('navigates only once when another sign-in button is clicked before the Google result arrives', async () => {
        const { fixture, authFlowFacadeSpy, initializeGoogle, navigationServiceSpy } = createComponent('login', {
            initialReturnUrl: '/profile?tab=security',
        });
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<GoogleLoginResult>();
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(pending);
        enterAuthEmail(fixture, 'reader@example.test');
        requiredItem(initializeGoogle.mock.calls, 0)[0]('google-fixture');
        fixture.detectChanges();
        const password = action(host, 'password-entry');
        expect(password.disabled).toBe(true);
        password.click();
        pending.next('success');
        pending.complete();
        await vi.waitFor(() => {
            expect(navigationServiceSpy.navigateToReturnUrlAsync).toHaveBeenCalledExactlyOnceWith('/profile?tab=security');
        });
        expect(authFlowFacadeSpy.login).not.toHaveBeenCalled();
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
                expect(authFlowFacadeSpy.login).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ rememberMe: false }));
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

function emailCodeInput(host: HTMLElement, selector: string): HTMLInputElement {
    const element = host.querySelector(selector);
    if (!(element instanceof HTMLInputElement)) {
        throw new Error(`Expected the rendered control ${selector}`);
    }
    return element;
}

function action(host: HTMLElement, id: string): HTMLButtonElement {
    const button = host.querySelector(`[data-testid="${id}"] button, button[data-testid="${id}"]`);
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Missing auth action ${id}`);
    }
    return button;
}

function openPasswordStep(fixture: ComponentFixture<AuthComponent>, email = 'user@example.test'): void {
    enterAuthEmail(fixture, email);
    const host = fixture.nativeElement as HTMLElement;
    action(host, 'password-entry').click();
    fixture.detectChanges();
    expect(host.querySelector('fd-auth-login-form #current-password')).toBeInstanceOf(HTMLInputElement);
}

function createPasswordComponent(email?: string): AuthComponentTestContext {
    const context = createComponent();
    openPasswordStep(context.fixture, email);
    return context;
}

async function requestCodeAsync(fixture: ComponentFixture<AuthComponent>): Promise<HTMLElement> {
    enterAuthEmail(fixture, 'reader@example.test');
    const host = fixture.nativeElement as HTMLElement;
    action(host, 'email-code-entry').click();
    await fixture.whenStable();
    fixture.detectChanges();
    return host;
}

function enterCode(host: HTMLElement, value: string): void {
    const code = emailCodeInput(host, '#auth-email-code');
    code.value = value;
    code.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Email validation on the sign-in screen', () => {
    it.each([
        ['', 'FORM_ERRORS.REQUIRED'],
        ['reader@', 'FORM_ERRORS.EMAIL'],
    ] as const)('hides validation for "%s" until requesting a code, then validates each edit', async (value, error) => {
        const { fixture, authFlowFacadeSpy } = createComponent();
        const host = fixture.nativeElement as HTMLElement;
        const field = loginInput(host, 'email');
        const alert = '#auth-login-email-error[role="alert"]';
        field.focus();
        enterAuthEmail(fixture, value);
        expect(document.activeElement).toBe(field);
        expect(host.querySelector(alert)).toBeNull();
        field.blur();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(field.getAttribute('aria-invalid')).toBeNull();
        expect(host.querySelector(alert)).toBeNull();

        const send = action(host, 'email-code-entry');
        send.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(authFlowFacadeSpy.requestEmailLoginCode).not.toHaveBeenCalled();
        expect(field.getAttribute('aria-invalid')).toBe('true');
        expect(field.getAttribute('aria-describedby')).toBe('auth-login-email-error');
        expect(host.querySelector(alert)?.textContent).toContain(error);

        enterAuthEmail(fixture, value === '' ? 'reader@' : '');
        expect(host.querySelector(alert)?.textContent).toContain(value === '' ? 'FORM_ERRORS.EMAIL' : 'FORM_ERRORS.REQUIRED');
        enterAuthEmail(fixture, 'reader@example.test');
        expect(field.getAttribute('aria-invalid')).toBeNull();
        expect(host.querySelector(alert)).toBeNull();
        expect(authFlowFacadeSpy.requestEmailLoginCode).not.toHaveBeenCalled();
        send.click();
        await fixture.whenStable();
        expect(authFlowFacadeSpy.requestEmailLoginCode).toHaveBeenCalledExactlyOnceWith('reader@example.test');
    });
});

describe('Sign-in with an email code', () => {
    it.each(['email-code-entry', 'password-entry'] as const)('uses the most recent autofilled address for %s', async id => {
        const { fixture, authFlowFacadeSpy } = createComponent();
        const host = fixture.nativeElement as HTMLElement;
        enterAuthEmail(fixture, 'original@example.test');
        const address = 'autofilled@example.test';
        loginInput(host, 'email').value = address;
        action(host, id).click();
        await fixture.whenStable();
        fixture.detectChanges();
        if (id === 'email-code-entry') {
            expect(authFlowFacadeSpy.requestEmailLoginCode).toHaveBeenCalledExactlyOnceWith(address);
        } else {
            expect(loginInput(host, 'email').value).toBe(address);
            expect(authFlowFacadeSpy.requestEmailLoginCode).not.toHaveBeenCalled();
        }
        expect(host.querySelector('fd-auth-address')?.textContent).toContain(address);
    });

    it('opens password and recovery for an empty address without submitting or showing a required error', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent();
        const host = fixture.nativeElement as HTMLElement;
        action(host, 'password-entry').click();
        await fixture.whenStable();
        expect(loginInput(host, 'email').value).toBe('');
        expect(loginInput(host, 'email').hidden).toBe(false);
        expect(host.querySelector('#current-password')).toBeInstanceOf(HTMLInputElement);
        authButton(host, 'button', 'AUTH.LOGIN.FORGOT_PASSWORD').click();
        fixture.detectChanges();
        expect(host.querySelector('fd-auth-password-reset-form input')).toBeInstanceOf(HTMLInputElement);
        expect(authFlowFacadeSpy.requestEmailLoginCode).not.toHaveBeenCalled();
    });

    it.each(['invalid'])('rejects an invalid address "%s" before sending a code or opening password sign-in', async email => {
        const { fixture, authFlowFacadeSpy } = createComponent();
        const host = fixture.nativeElement as HTMLElement;
        enterAuthEmail(fixture, email);
        action(host, 'password-entry').click();
        fixture.detectChanges();
        expect(loginInput(host, 'email').getAttribute('aria-invalid')).toBe('true');
        expect(host.querySelector('#current-password')).toBeNull();
        expect(authFlowFacadeSpy.login).not.toHaveBeenCalled();
        submitAuthForm(host);
        await fixture.whenStable();
        expect(authFlowFacadeSpy.requestEmailLoginCode).not.toHaveBeenCalled();
        expect(host.querySelector('#auth-email-code')).toBeNull();
    });

    it('starts registration by sending a code, without asking for a password or creating an account yet', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent('register');
        const host = await requestCodeAsync(fixture);
        expect(authFlowFacadeSpy.requestEmailLoginCode).toHaveBeenCalledExactlyOnceWith('reader@example.test');
        expect(host.querySelector('#auth-email-code')).toBeInstanceOf(HTMLInputElement);
        expect(host.querySelector('input[type="password"],input[type="checkbox"]')).toBeNull();
        expect(authFlowFacadeSpy.login).not.toHaveBeenCalled();
        expect(authFlowFacadeSpy.loginWithEmailCode).not.toHaveBeenCalled();
    });

    it('supports numeric autofill and leading zeros and remembers sign-in without a checkbox', async () => {
        const { fixture, authFlowFacadeSpy, navigationServiceSpy, dialogRefSpy } = createComponent('login', {
            initialReturnUrl: '/products',
        });
        const host = await requestCodeAsync(fixture);
        const input = emailCodeInput(host, '#auth-email-code');
        expect(input.autocomplete).toBe('one-time-code');
        expect(input.inputMode).toBe('numeric');
        expect(input.maxLength).toBe('001234'.length);
        expect(input.type).toBe('text');
        expect(host.querySelector('input[type="checkbox"]')).toBeNull();
        enterCode(host, '12x456');
        submitAuthForm(host);
        await fixture.whenStable();
        expect(authFlowFacadeSpy.loginWithEmailCode).not.toHaveBeenCalled();
        enterCode(host, '001234');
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

describe('Concurrent sign-in choices', () => {
    it('keeps the pending Google request in control when other entry actions arrive before the next render', async () => {
        const { fixture, initializeGoogle, startGoogle, authFlowFacadeSpy, routerSpy, dialogRefSpy } = createComponent(
            'login',
            {},
            {
                google: { ready: signal(true) },
            },
        );
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<GoogleLoginResult>();
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(pending);
        requiredItem(initializeGoogle.mock.calls, 0)[0]('google-credential');
        action(host, 'google-login').click();
        action(host, 'password-entry').click();
        fixture.debugElement.query(By.css('fd-auth-providers')).triggerEventHandler('telegramSelected');
        fixture.detectChanges();
        const providers = fixture.debugElement.query(By.css('fd-auth-providers'));
        providers.triggerEventHandler('emailSelected');
        providers.query(By.css('fd-auth-method-button')).triggerEventHandler('selected');
        expect(fixture.componentInstance['emailChosen']()).toBe(false);
        expect(startGoogle).not.toHaveBeenCalled();
        expect(action(host, 'google-login').disabled).toBe(true);
        expect(action(host, 'password-entry').disabled).toBe(true);
        expect(routerSpy.navigate).not.toHaveBeenCalled();
        expect(dialogRefSpy.close).not.toHaveBeenCalled();
        pending.next('unknown');
        pending.complete();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.textContent).toContain('FORM_ERRORS.UNKNOWN');
    });

    it('keeps a single code verification pending across competing actions and reports a service failure', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent();
        const pending = new Subject<AuthLoginResult>();
        authFlowFacadeSpy.loginWithEmailCode.mockReturnValueOnce(pending);
        const host = await requestCodeAsync(fixture);
        const codeForm = fixture.debugElement.query(By.css('fd-auth-email-code-form'));
        const emailProof = { email: 'reader@example.test', code: '123456', rememberMe: true };
        codeForm.triggerEventHandler('verify', emailProof);
        codeForm.triggerEventHandler('verify', emailProof);
        codeForm.triggerEventHandler('password', emailProof.email);
        action(host, 'auth-other-methods').click();
        fixture.detectChanges();
        expect(authFlowFacadeSpy.loginWithEmailCode).toHaveBeenCalledOnce();
        expect(host.querySelector('#auth-email-code')).toBeInstanceOf(HTMLInputElement);
        expect(action(host, 'auth-other-methods').disabled).toBe(true);
        pending.next('unknown');
        pending.complete();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.EMAIL_CODE.UNAVAILABLE');
        expect(action(host, 'auth-other-methods').disabled).toBe(false);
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

    it('prevents duplicate verification and releases alternative methods after an invalid code', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent();
        const pending = new Subject<AuthLoginResult>();
        authFlowFacadeSpy.loginWithEmailCode.mockReturnValueOnce(pending);
        const host = await requestCodeAsync(fixture);
        enterCode(host, '123456');
        fixture.detectChanges();
        expect(authFlowFacadeSpy.loginWithEmailCode).toHaveBeenCalledOnce();
        expect(host.querySelector('button[type="submit"]')).toBeNull();
        expect(host.querySelector('[role="status"]')?.textContent).toContain('AUTH.EMAIL_CODE.CHECKING');
        submitAuthForm(host);
        expect(authFlowFacadeSpy.loginWithEmailCode).toHaveBeenCalledOnce();
        expect(action(host, 'password-entry').disabled).toBe(true);
        pending.next('invalidCredentials');
        pending.complete();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.textContent).toContain('AUTH.EMAIL_CODE.INVALID');
        const input = emailCodeInput(host, '#auth-email-code');
        expect(input.value).toBe('');
        expect(document.activeElement).toBe(input);
        expect(host.querySelector('[data-testid="email-code-retry"]')).toBeNull();
        enterCode(host, '00123');
        expect(authFlowFacadeSpy.loginWithEmailCode).toHaveBeenCalledOnce();
        expect(action(host, 'password-entry').disabled).toBe(false);
        enterCode(host, '001234');
        expect(authFlowFacadeSpy.loginWithEmailCode).toHaveBeenCalledTimes(2);
    });
});

describe('Email code recovery and availability', () => {
    it.each(['auth-change-email', 'auth-other-methods'])(
        'clears invalid codes on %s and resumes the same address without sending another email',
        async back => {
            const { fixture, authFlowFacadeSpy } = createComponent();
            authFlowFacadeSpy.loginWithEmailCode.mockReturnValueOnce(of('invalidCredentials'));
            const host = await requestCodeAsync(fixture);
            enterCode(host, '001234');
            await fixture.whenStable();
            fixture.detectChanges();
            expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.EMAIL_CODE.INVALID');
            expect(authButton(host, 'button', 'AUTH.EMAIL_CODE.WAIT').disabled).toBe(true);
            action(host, back).click();
            fixture.detectChanges();
            expect(loginInput(host, 'email').value).toBe('reader@example.test');
            action(host, 'email-code-entry').click();
            await fixture.whenStable();
            fixture.detectChanges();
            expect(emailCodeInput(host, '#auth-email-code').value).toBe('');
            expect(authFlowFacadeSpy.requestEmailLoginCode).toHaveBeenCalledOnce();
            expect(host.textContent).not.toContain('AUTH.EMAIL_CODE.INVALID');
            action(host, 'password-entry').click();
            fixture.detectChanges();
            expect(loginInput(host, 'email').value).toBe('reader@example.test');
            expect(loginInput(host, 'password').value).toBe('');
        },
    );

    it('makes a single request after switching from password and resumes a pending challenge without resending', async () => {
        const { fixture, authFlowFacadeSpy } = createPasswordComponent();
        const host = fixture.nativeElement as HTMLElement;
        action(host, 'email-code-entry').click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(authFlowFacadeSpy.requestEmailLoginCode).toHaveBeenCalledExactlyOnceWith('user@example.test');
        expect(host.querySelector('#auth-email-code')).toBeInstanceOf(HTMLInputElement);
        const pending = sessionStorage.getItem('fd.auth.pendingEmail');
        expect(pending).not.toBeNull();
        action(host, 'password-entry').click();
        fixture.detectChanges();
        expect(sessionStorage.getItem('fd.auth.pendingEmail')).toBeNull();
        expect(loginInput(host, 'email').value).toBe('user@example.test');
        action(host, 'email-code-entry').click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(sessionStorage.getItem('fd.auth.pendingEmail')).toBe(pending);
        expect(host.querySelector('#auth-email-code')).toBeInstanceOf(HTMLInputElement);
        expect(authFlowFacadeSpy.requestEmailLoginCode).toHaveBeenCalledOnce();
        expect(authFlowFacadeSpy.loginWithEmailCode).not.toHaveBeenCalled();
    });
});

describe('Email challenge lifetime', () => {
    const codeLifetimeMs = 600_000;
    it('offers a new code when the previous one expired on the password step', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent();
        const timer = vi.spyOn(TestBed.inject(BrowserWindowService), 'setTimeout');
        const host = await requestCodeAsync(fixture);
        action(host, 'password-entry').click();
        fixture.detectChanges();
        expect(action(host, 'email-code-entry').textContent).toContain('AUTH.EMAIL_CODE.ENTER');
        const expire = timer.mock.calls.find(([, delay]) => delay === codeLifetimeMs)?.[0];
        expect(expire).toBeTypeOf('function');
        expire?.();
        fixture.detectChanges();
        expect(action(host, 'email-code-entry').textContent).toContain('AUTH.EMAIL_CODE.SEND');
        action(host, 'email-code-entry').click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(authFlowFacadeSpy.requestEmailLoginCode).toHaveBeenCalledTimes(2);
        timer.mockRestore();
    });

    it('requests a fresh code after editing the challenge address', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent();
        const host = await requestCodeAsync(fixture);
        action(host, 'auth-change-email').click();
        fixture.detectChanges();
        enterAuthEmail(fixture, 'changed@example.test');
        action(host, 'email-code-entry').click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(authFlowFacadeSpy.requestEmailLoginCode.mock.calls).toEqual([['reader@example.test'], ['changed@example.test']]);
        enterCode(host, '000123');
        await fixture.whenStable();
        expect(authFlowFacadeSpy.loginWithEmailCode).toHaveBeenCalledExactlyOnceWith({
            email: 'changed@example.test',
            code: '000123',
            rememberMe: true,
        });
    });
});

describe('Email code availability', () => {
    it('discards a pending code request on dismissal and blocks a second send while waiting', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent();
        const pending = new Subject<AuthEmailRequestResult>();
        authFlowFacadeSpy.requestEmailLoginCode.mockReturnValueOnce(pending);
        const host = await requestCodeAsync(fixture);
        expect(action(host, 'email-code-entry').disabled).toBe(true);
        submitAuthForm(host);
        expect(authFlowFacadeSpy.requestEmailLoginCode).toHaveBeenCalledOnce();
        expect(action(host, 'password-entry').disabled).toBe(true);
        fixture.destroy();
        pending.next('success');
        pending.complete();
        await waitForAsyncTasksAsync();
        expect(authFlowFacadeSpy.loginWithEmailCode).not.toHaveBeenCalled();
        expect(host.querySelector('#auth-email-code')).toBeNull();
    });

    it.each([{ confirmationUserId: 'owner' }, { initialAdminReturnUrl: '/admin' }, { inlineSignIn: true }, { hideTelegram: true }])(
        'does not offer code login during a restricted flow %o',
        inputs => {
            const { fixture } = createComponent('login', inputs);
            expect((fixture.nativeElement as HTMLElement).querySelector('[data-testid="email-code-entry"]')).toBeNull();
        },
    );
});

describe('AuthComponent recovery alternatives', () => {
    it.each([true, false])('ignores premature recovery code events and returns to empty credentials for inline=%s', inlineSignIn => {
        const { fixture, authFlowFacadeSpy } = createComponent('login', { inlineSignIn, initialPasswordReset: true });
        const host = fixture.nativeElement as HTMLElement;
        const reset = fixture.debugElement.query(By.css('fd-auth-password-reset-form'));
        reset.triggerEventHandler('passwordResetCode', 'stale@example.test');
        fixture.detectChanges();
        expect(host.querySelector('fd-auth-password-reset-form')).toBeInstanceOf(HTMLElement);
        expect(authFlowFacadeSpy.requestEmailLoginCode).not.toHaveBeenCalled();
        reset.triggerEventHandler('passwordResetClose');
        fixture.detectChanges();
        expect(loginInput(host, 'email').value).toBe('');
        expect(loginInput(host, 'password').value).toBe('');
        expect(host.querySelector('[data-testid="email-code-entry"]') !== null).toBe(!inlineSignIn);
    });

    it('uses the corrected address when going back and discards the previous password', () => {
        const { component, fixture } = createPasswordComponent();
        const host = fixture.nativeElement as HTMLElement;
        const field = loginInput(host, 'password');
        field.value = 'example-only';
        field.dispatchEvent(new Event('input', { bubbles: true }));
        component['onPasswordResetOpen']();
        fixture.detectChanges();
        component['passwordResetModel'].set({ email: 'corrected@example.test' });
        component['onPasswordResetClose']();
        fixture.detectChanges();
        expect(loginInput(host, 'email').value).toBe('corrected@example.test');
        expect(loginInput(host, 'password').value).toBe('');
    });

    it('requests a code for the confirmed reset address and clears the previous password', async () => {
        const { authFlowFacadeSpy, component, fixture } = createPasswordComponent();
        const host = fixture.nativeElement as HTMLElement;
        const email = 'second@example.test';
        authFlowFacadeSpy.requestPasswordReset.mockReturnValueOnce(of('success'));
        component['onPasswordResetOpen']();
        component['passwordResetModel'].set({ email });
        fixture.detectChanges();
        await component['requestPasswordResetAsync']();
        fixture.detectChanges();
        authButton(host, 'button', 'AUTH.RESET.SIGN_IN_CODE').click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(authFlowFacadeSpy.requestEmailLoginCode).toHaveBeenCalledExactlyOnceWith(email, true);
        expect(component['loginModel']()).toEqual({ email, password: '' });
        expect(host.querySelector('fd-auth-code-input')).not.toBeNull();
        expect(component['showPasswordReset']()).toBe(false);
        enterCode(host, '000321');
        expect(authFlowFacadeSpy.loginWithEmailCode).toHaveBeenCalledExactlyOnceWith({
            email,
            code: '000321',
            rememberMe: true,
            existingAccountOnly: true,
        });
    });
    it('keeps the resend deadline when editing the reset address', async () => {
        const { authFlowFacadeSpy, component, fixture } = createPasswordComponent();
        authFlowFacadeSpy.requestPasswordReset.mockReturnValueOnce(of('success'));
        component['onPasswordResetOpen']();
        fixture.detectChanges();
        await component['requestPasswordResetAsync']();
        fixture.detectChanges();
        action(fixture.nativeElement as HTMLElement, 'auth-change-email').click();
        fixture.detectChanges();
        expect(component['passwordResetSent']()).toBe(false);
        expect(component['passwordResetCooldownSeconds']()).toBeGreaterThan(0);
        await component['requestPasswordResetAsync']();
        expect(authFlowFacadeSpy.requestPasswordReset).toHaveBeenCalledOnce();
    });
});

describe('AuthComponent password reset', () => {
    it('clears a failed request before retry and keeps the successful confirmation free of the old error', async () => {
        const { authFlowFacadeSpy, component, fixture } = createPasswordComponent();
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
        const { authFlowFacadeSpy, component, fixture } = createPasswordComponent();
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
        const { component, fixture } = createPasswordComponent('user@example.com');
        const host = fixture.nativeElement as HTMLElement;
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
        const { authFlowFacadeSpy, component } = createPasswordComponent();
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
        const { authFlowFacadeSpy, component } = createPasswordComponent();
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
        const { authFlowFacadeSpy, component } = createPasswordComponent();
        component['onPasswordResetOpen']();
        component['passwordResetModel'].set({ email: 'user@example.com' });
        component['passwordResetCooldownSeconds'].set(1);

        await submit(component['passwordResetForm']);

        expect(authFlowFacadeSpy.requestPasswordReset).not.toHaveBeenCalled();
    });
});

describe('rendered auth form ownership', () => {
    it('leaves navigation to the current page when a password login completes after the form closes', async () => {
        const { fixture, authFlowFacadeSpy, navigationServiceSpy, dialogRefSpy } = createComponent('login', {
            initialReturnUrl: '/profile',
        });
        openPasswordStep(fixture);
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
        const email = 'return-to-sign-in@example.test';
        const { fixture, authFlowFacadeSpy } = createPasswordComponent(email);
        const host = fixture.nativeElement as HTMLElement;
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
    it('keeps the password form busy until navigation completes', async () => {
        const { fixture, authFlowFacadeSpy, navigationServiceSpy, dialogRefSpy } = createPasswordComponent();
        const host = fixture.nativeElement as HTMLElement;
        const pendingNavigation = new Subject<void>();
        const navigate = navigationServiceSpy.navigateToReturnUrlAsync;
        navigate.mockReturnValueOnce(firstValueFrom(pendingNavigation));
        const request = authFlowFacadeSpy.login;
        request.mockReturnValue(of('success'));
        const submitButton = authButton(host, 'button[type="submit"]', 'AUTH.LOGIN.LOGIN');
        submitRenderedLogin(fixture);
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

describe('Reviewing an address replaced by a password manager', () => {
    it.each(['AUTH.LOGIN.LOGIN', 'AUTH.EMAIL_CODE.SEND', 'AUTH.LOGIN.FORGOT_PASSWORD', 'AUTH.LOGIN.RESTORE'])(
        'requires review before %s when the browser silently replaces a hidden username',
        async label => {
            const { fixture, authFlowFacadeSpy, host } = await createDeletedAccountPromptAsync();
            const revised = 'other@example.test';
            const button = label === 'AUTH.EMAIL_CODE.SEND' ? action(host, 'email-code-entry') : authButton(host, 'button', label);
            expect(host.querySelector('fd-auth-address')?.textContent).toContain('user@example.test');
            loginInput(host, 'email').value = revised;
            loginInput(host, 'password').value = 'another-autofilled-password';
            button.click();
            button.click();
            await fixture.whenStable();
            fixture.detectChanges();
            const visibleEmail = loginInput(host, 'email');
            expect(visibleEmail.closest('[hidden]')).toBeNull();
            expect(visibleEmail.value).toBe(revised);
            expect(document.activeElement).toBe(visibleEmail);
            expect(host.querySelector('fd-auth-password-reset-form, #current-password')).toBeNull();
            expect(authFlowFacadeSpy.login).toHaveBeenCalledOnce();
            expect(authFlowFacadeSpy.restoreAccount).not.toHaveBeenCalled();
            expect(authFlowFacadeSpy.requestEmailLoginCode).not.toHaveBeenCalled();
            expect(authFlowFacadeSpy.requestPasswordReset).not.toHaveBeenCalled();
            action(host, 'password-entry').click();
            fixture.detectChanges();
            expect(loginInput(host, 'email').value).toBe(revised);
            expect(loginInput(host, 'password').value).toBe('');
        },
    );

    it('never reuses a previous code when password autofill selects another account', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent();
        const host = await requestCodeAsync(fixture);
        enterCode(host, '12345');
        action(host, 'password-entry').click();
        fixture.detectChanges();
        loginInput(host, 'email').value = 'other@example.test';
        const password = loginInput(host, 'password');
        password.value = 'other-password';
        password.dispatchEvent(new Event('input', { bubbles: true }));
        action(host, 'email-code-entry').click();
        fixture.detectChanges();
        expect(loginInput(host, 'email').value).toBe('other@example.test');
        expect(host.querySelector('#auth-email-code')).toBeNull();
        expect(authFlowFacadeSpy.requestEmailLoginCode).toHaveBeenCalledExactlyOnceWith('reader@example.test');
        action(host, 'email-code-entry').click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(authFlowFacadeSpy.requestEmailLoginCode.mock.calls).toEqual([['reader@example.test'], ['other@example.test']]);
        expect(emailCodeInput(host, '#auth-email-code').value).toBe('');
        expect(authFlowFacadeSpy.loginWithEmailCode).not.toHaveBeenCalled();
    });
});

describe('Account restoration after browser autofill', () => {
    it.each(['sign-in', 'restore'])('does not reuse a silently cleared native password for %s', async intent => {
        const { fixture, authFlowFacadeSpy, host } = await createDeletedAccountPromptAsync();
        authFlowFacadeSpy.login.mockReturnValue(of('invalidCredentials'));
        authFlowFacadeSpy.restoreAccount.mockReturnValue(of(false));
        const password = loginInput(host, 'password');
        password.value = '';

        const button =
            intent === 'sign-in'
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
        const { fixture, authFlowFacadeSpy, host } = await createDeletedAccountPromptAsync('single-step');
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
        expect(authFlowFacadeSpy.restoreAccount).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ email, password }), true);
    });
});

describe('Account restoration before the prompt redraws', () => {
    it.each(['sign-in', 'restore'])(
        'returns to the visible address field if autofill makes the username invalid before %s',
        async intent => {
            const { fixture, authFlowFacadeSpy, host } = await createDeletedAccountPromptAsync();
            const button = authButton(host, 'button', intent === 'restore' ? 'AUTH.LOGIN.RESTORE' : 'AUTH.LOGIN.LOGIN');
            const email = loginInput(host, 'email');
            email.value = 'missing-at-symbol';
            email.dispatchEvent(new Event('input', { bubbles: true }));
            button.click();
            await fixture.whenStable();
            fixture.detectChanges();
            const visibleEmail = loginInput(host, 'email');
            expect(visibleEmail.closest('[hidden]')).toBeNull();
            expect(visibleEmail.value).toBe('missing-at-symbol');
            expect(document.activeElement).toBe(visibleEmail);
            expect(host.querySelector('#current-password')).toBeNull();
            expect(authFlowFacadeSpy.restoreAccount).not.toHaveBeenCalled();
            expect(authFlowFacadeSpy.login).toHaveBeenCalledOnce();
        },
    );

    it('requires a fresh sign-in for an address entered before the restore prompt redraws', async () => {
        const { fixture, authFlowFacadeSpy, host } = await createDeletedAccountPromptAsync('single-step');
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
        expect(authFlowFacadeSpy.restoreAccount).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ email: replacement }), true);
    });

    it('focuses the newly invalid address on the single-step login before the restore prompt redraws', async () => {
        const { fixture, authFlowFacadeSpy, host } = await createDeletedAccountPromptAsync('single-step');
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

async function createDeletedAccountPromptAsync(
    layout: 'single-step' | 'email-first' = 'email-first',
): Promise<AuthComponentTestContext & { host: HTMLElement }> {
    const context = layout === 'single-step' ? createComponent('login', { hideTelegram: true }) : createPasswordComponent();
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
    it('keeps the Google request in control when send code is clicked before redraw', async () => {
        const { fixture, authFlowFacadeSpy, initializeGoogle } = createComponent('register');
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<GoogleLoginResult>();
        authFlowFacadeSpy.loginWithGoogle.mockReturnValueOnce(pending);
        authFlowFacadeSpy.requestEmailLoginCode.mockReturnValueOnce(of('rateLimited'));
        enterAuthEmail(fixture, 'register@example.test');
        const sendCode = action(host, 'email-code-entry');

        requiredItem(initializeGoogle.mock.calls, 0)[0]('google-fixture');
        sendCode.click();
        await waitForAsyncTasksAsync();
        fixture.detectChanges();

        expect(authFlowFacadeSpy.loginWithGoogle).toHaveBeenCalledOnce();
        expect(authFlowFacadeSpy.requestEmailLoginCode).not.toHaveBeenCalled();
        expect(sendCode.disabled).toBe(true);

        pending.next('unknown');
        pending.complete();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(sendCode.disabled).toBe(false);
        });
        sendCode.click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.querySelector('[role="alert"]')?.textContent).toContain('FORM_ERRORS.RATE_LIMITED');
        });
        expect(authFlowFacadeSpy.requestEmailLoginCode).toHaveBeenCalledExactlyOnceWith('register@example.test');
    });
});

describe('AuthComponent pending form results after destruction', () => {
    it('leaves navigation to the current view when code verification finishes after the old form closes', async () => {
        const { fixture, authFlowFacadeSpy, navigationServiceSpy, dialogRefSpy } = createComponent('register');
        const pending = new Subject<AuthLoginResult>();
        authFlowFacadeSpy.loginWithEmailCode.mockReturnValueOnce(pending);
        const host = await requestCodeAsync(fixture);
        enterCode(host, '000123');
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.loginWithEmailCode).toHaveBeenCalledOnce();
        });

        fixture.destroy();
        pending.next('success');
        pending.complete();
        await waitForAsyncTasksAsync();

        expect(navigationServiceSpy.navigateToReturnUrlAsync).not.toHaveBeenCalled();
        expect(dialogRefSpy.close).not.toHaveBeenCalled();
    });

    it('does not navigate from the old account restoration prompt after it closes', async () => {
        const { fixture, authFlowFacadeSpy, navigationServiceSpy, dialogRefSpy } = createPasswordComponent();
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
        const { fixture, authFlowFacadeSpy } = createPasswordComponent();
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
        const { fixture, authFlowFacadeSpy } = createPasswordComponent();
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
        const { fixture, authFlowFacadeSpy, navigationServiceSpy, dialogRefSpy } = createPasswordComponent();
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

describe('Authentication errors after switching steps', () => {
    it('clears failed password state when returning to the email step', async () => {
        const { fixture, authFlowFacadeSpy, host } = await createDeletedAccountPromptAsync();
        action(host, 'auth-change-email').click();
        fixture.detectChanges();
        expect(host.querySelector('fd-auth-email-code-form')).toBeInstanceOf(HTMLElement);
        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(host.textContent).not.toContain('AUTH.LOGIN.RESTORE');
        expect(authFlowFacadeSpy.restoreAccount).not.toHaveBeenCalled();
    });

    it('prevents another sign-in from replacing a pending account restoration', async () => {
        const { fixture, authFlowFacadeSpy, host } = await createDeletedAccountPromptAsync();
        const pending = new Subject<boolean>();
        authFlowFacadeSpy.restoreAccount.mockReturnValueOnce(pending);
        authButton(host, 'button', 'AUTH.LOGIN.RESTORE').click();
        action(host, 'auth-change-email').click();
        fixture.detectChanges();
        expect(authFlowFacadeSpy.restoreAccount).toHaveBeenCalledOnce();
        expect(action(host, 'email-code-entry').disabled).toBe(true);
        expect(action(host, 'auth-change-email').disabled).toBe(true);

        pending.next(false);
        pending.complete();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(action(host, 'auth-change-email').disabled).toBe(false);
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.LOGIN.RESTORE_ERROR');
        expect(authFlowFacadeSpy.requestEmailLoginCode).not.toHaveBeenCalled();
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

    it('keeps registration details available for retry after a failed code request', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent('register');
        authFlowFacadeSpy.requestEmailLoginCode.mockReturnValueOnce(of('unknown'));
        const host = await requestCodeAsync(fixture);
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('FORM_ERRORS.UNKNOWN');
        expect(loginInput(host, 'email').value).toBe('reader@example.test');
        expect(action(host, 'email-code-entry').disabled).toBe(false);
    });
});

describe('AuthComponent additional request ownership', () => {
    it('does not display a late reset error on the sign-in form after returning from password reset', async () => {
        const { fixture, authFlowFacadeSpy } = createPasswordComponent('sign-in@example.test');
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<AuthEmailRequestResult>();
        authFlowFacadeSpy.requestPasswordReset.mockReturnValueOnce(pending);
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
        const { fixture, authFlowFacadeSpy } = createPasswordComponent('original@example.test');
        const host = fixture.nativeElement as HTMLElement;
        const pending = new Subject<AuthEmailRequestResult>();
        authFlowFacadeSpy.requestPasswordReset.mockReturnValueOnce(pending);
        authButton(host, 'button', 'AUTH.LOGIN.FORGOT_PASSWORD').click();
        fixture.detectChanges();
        submitAuthForm(host);
        await vi.waitFor(() => {
            expect(authFlowFacadeSpy.requestPasswordReset).toHaveBeenCalledOnce();
        });

        authButton(host, 'button', 'AUTH.RESET.BACK').click();
        fixture.detectChanges();
        action(host, 'auth-change-email').click();
        fixture.detectChanges();
        openPasswordStep(fixture, 'another@example.test');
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
    it('keeps the pending password request in control and allows Google again on the email step', async () => {
        const { fixture, authFlowFacadeSpy, initializeGoogle, navigationServiceSpy } = createPasswordComponent();
        const host = fixture.nativeElement as HTMLElement;
        const submitted = authFlowFacadeSpy.login;
        const pending = new Subject<'unknown'>();
        submitted.mockReturnValueOnce(pending);
        authFlowFacadeSpy.loginWithGoogle.mockReturnValue(of('unknown'));

        submitRenderedLogin(fixture);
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

        action(host, 'auth-change-email').click();
        fixture.detectChanges();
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

describe('Password reset from an autofilled login', () => {
    it('prefills password reset once when the autofilled login control is activated twice before redraw', async () => {
        const { fixture, authFlowFacadeSpy } = createComponent('login', { hideTelegram: true });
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
        const { fixture, authFlowFacadeSpy } = createPasswordComponent();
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

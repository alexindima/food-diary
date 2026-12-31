import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { FdUiSelectComponent } from 'fd-ui-kit/select/fd-ui-select';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of } from 'rxjs';
import { describe, expect, it, type MockInstance, onTestFinished, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../../testing/async-testing';
import { stubScrollIntoView } from '../../../../../testing/dom-testing';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { NavigationService } from '../../../../services/navigation.service';
import { TelegramBackupEmailFlowService } from '../../../../shared/auth/telegram-backup-email-flow.service';
import { telegramLoginTicket } from '../../../../shared/auth/telegram-oidc-values';
import { TelegramUnlinkFlowService } from '../../../../shared/auth/telegram-unlink-flow.service';
import { TelegramWebAppService } from '../../../../shared/auth/telegram-web-app.service';
import { LocalizationService } from '../../../../shared/i18n/localization.service';
import { UserFacade } from '../../../../shared/lib/user.facade';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import type { User } from '../../../../shared/models/user.data';
import { BrowserWindowService } from '../../../../shared/platform/browser-window.service';
import { AuthComponent } from '../../components/auth/auth';
import { PendingEmailCodeService } from '../../lib/pending-email-code.service';
import { SignInPreferenceService } from '../../lib/sign-in-preference.service';
import { TelegramAuthFacade } from '../../lib/telegram-auth.facade';
import type { TelegramConfiguration, TelegramIntent } from '../../models/telegram-auth.data';
import { TelegramAuthComponent } from './telegram-auth';

const CONFIGURATION: TelegramConfiguration = { loginEnabled: true, registrationEnabled: true, oidcEnabled: true };
const INTENT: TelegramIntent = {
    ticket: telegramLoginTicket('abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG'),
    nextAction: 'onboarding',
    expiresAtUtc: '2099-01-01T00:00:00Z',
};
const USER: User = {
    id: entityId<'user'>('user-1'),
    email: 'user@example.com',
    firstName: 'Alex',
    lastName: 'Smith',
    hasPassword: true,
    isActive: true,
    isEmailConfirmed: true,
    pushNotificationsEnabled: false,
    fastingPushNotificationsEnabled: false,
    socialPushNotificationsEnabled: false,
    fastingCheckInReminderHours: 1,
    fastingCheckInFollowUpReminderHours: 1,
};

@Component({
    selector: 'fd-auth',
    template: '<p>Existing account sign-in</p>',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class ExistingAuthStubComponent {
    public readonly initialReturnUrl = input<string | null>(null);
    public readonly inlineSignIn = input(false);
    public readonly existingAccountSignIn = input(false);
    public readonly hideTelegram = input(false);
}

class TelegramAuthDoubles {
    public readonly facade = {
        configurationStatus: signal<string | null>(null),
        configuration: signal<TelegramConfiguration | null>(CONFIGURATION),
        intent: signal<TelegramIntent | null>(null),
        busy: signal(false),
        errorKey: signal<string | null>(null),
        loadConfigurationAsync: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
        restoreIntent: vi.fn<TelegramAuthFacade['restoreIntent']>().mockReturnValue(null),
        takeRedirect: vi.fn<TelegramAuthFacade['takeRedirect']>().mockReturnValue(null),
        clearIntent: vi.fn(),
        reportCallbackFailure: vi.fn<(reason: 'verification' | 'cancelled') => void>(),
        exchangeAsync: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
        beginAsync: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
        completeAsync: vi.fn<() => Promise<boolean>>().mockResolvedValue(true),
    };
    public readonly auth = {
        onLogoutAsync: vi.fn().mockResolvedValue(undefined),
        isAuthenticated: signal(false),
        requiresEmailVerification: signal(false),
        mustChangePassword: signal(false),
    };
    public readonly users = { user: signal<User | null>(null), getInfo: vi.fn().mockReturnValue(of(USER)) };
    public readonly unlink = { handleCallbackAsync: vi.fn().mockResolvedValue('unhandled') };
    public readonly toast = { success: vi.fn() };
    public readonly preference = { remember: vi.fn<SignInPreferenceService['remember']>() };
    public readonly navigation = {
        navigateToAuthAsync: vi.fn().mockResolvedValue(undefined),
        navigateToProfileAsync: vi.fn().mockResolvedValue(undefined),
        navigateToHomeAsync: vi.fn().mockResolvedValue(undefined),
        navigateToReturnUrlAsync: vi.fn().mockResolvedValue(undefined),
        navigateToEmailVerificationPendingAsync: vi.fn().mockResolvedValue(undefined),
        navigateToRequiredPasswordChangeAsync: vi.fn().mockResolvedValue(undefined),
    };
    public readonly browser = {
        replaceCurrentUrl: vi.fn(),
        getPathname: vi.fn().mockReturnValue('/auth/telegram'),
        getSearch: vi.fn().mockReturnValue(''),
    };
    public readonly backupEmail = { handleCallbackAsync: vi.fn<() => Promise<boolean>>().mockResolvedValue(false) };
    public readonly telegram = { claimAutomaticSignInAsync: vi.fn().mockResolvedValue(false) };
}

type TelegramAuthHarness = TelegramAuthDoubles & {
    fixture: ComponentFixture<TelegramAuthComponent>;
    root: HTMLElement;
};

function createHarness(
    query: Record<string, string | undefined> = {},
    doubles = new TelegramAuthDoubles(),
    history: 'stub' | 'native' = 'stub',
): TelegramAuthHarness {
    doubles.facade.clearIntent.mockImplementation(() => {
        doubles.facade.intent.set(null);
        doubles.facade.errorKey.set(null);
    });
    doubles.facade.reportCallbackFailure.mockImplementation(reason => {
        doubles.facade.errorKey.set(reason === 'verification' ? 'AUTH.TELEGRAM.VERIFICATION_FAILED' : 'AUTH.TELEGRAM.CANCELLED');
    });
    TestBed.configureTestingModule({
        imports: [TelegramAuthComponent],
        providers: [
            provideTranslateTesting(),
            { provide: TelegramUnlinkFlowService, useValue: doubles.unlink },
            { provide: FdUiToastService, useValue: doubles.toast },
            { provide: AuthService, useValue: doubles.auth },
            { provide: UserFacade, useValue: doubles.users },
            { provide: NavigationService, useValue: doubles.navigation },
            { provide: SignInPreferenceService, useValue: doubles.preference },
            { provide: TelegramWebAppService, useValue: doubles.telegram },
            { provide: LocalizationService, useValue: { getCurrentLanguage: (): string => 'ru' } },
            history === 'native' ? BrowserWindowService : { provide: BrowserWindowService, useValue: doubles.browser },
            { provide: TelegramBackupEmailFlowService, useValue: doubles.backupEmail },
            { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
        ],
    }).overrideComponent(TelegramAuthComponent, {
        remove: { imports: [AuthComponent], providers: [TelegramAuthFacade] },
        add: { imports: [ExistingAuthStubComponent], providers: [{ provide: TelegramAuthFacade, useValue: doubles.facade }] },
    });
    const fixture = TestBed.createComponent(TelegramAuthComponent);
    fixture.componentRef.setInput('returnUrl', query['returnUrl']);
    fixture.detectChanges();
    return Object.assign(doubles, { fixture, root: fixture.nativeElement as HTMLElement });
}

function trackCallbackLocation(query: Record<string, string>): MockInstance<History['replaceState']> {
    const originalUrl = window.location.href;
    const originalState: unknown = window.history.state;
    window.history.replaceState({}, '', `/auth/telegram?${new URLSearchParams(query).toString()}`);
    const replace = vi.spyOn(window.history, 'replaceState');
    onTestFinished(() => {
        replace.mockRestore();
        window.history.replaceState(originalState, '', originalUrl);
    });
    return replace;
}

async function settleAsync(harness: TelegramAuthHarness): Promise<void> {
    await waitForAsyncTasksAsync();
    harness.fixture.detectChanges();
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();
}

async function expectAutomaticSignInSettledAsync(harness: TelegramAuthHarness): Promise<void> {
    await vi.waitFor(() => {
        harness.fixture.detectChanges();
        expect(harness.root.querySelector('[role="status"]')).toBeNull();
    });
}

function button(harness: TelegramAuthHarness, key: string): HTMLButtonElement {
    const result = [...harness.root.querySelectorAll('button')].find(item => item.textContent.includes(key));
    if (result === undefined) {
        throw new Error(`Missing Telegram action: ${key}`);
    }
    return result;
}

async function clickAsync(harness: TelegramAuthHarness, key: string): Promise<void> {
    button(harness, key).click();
    await settleAsync(harness);
}

async function createIntentHarnessAsync(nextAction: TelegramIntent['nextAction'] = 'onboarding'): Promise<TelegramAuthHarness> {
    const doubles = new TelegramAuthDoubles();
    doubles.facade.intent.set({ ...INTENT, nextAction });
    const harness = createHarness({}, doubles);
    await settleAsync(harness);
    return harness;
}

describe('Telegram automatic sign-in', () => {
    it('opens the diary automatically for a freshly verified linked Mini App account', async () => {
        const doubles = new TelegramAuthDoubles();
        doubles.telegram.claimAutomaticSignInAsync.mockResolvedValue(true);
        doubles.facade.beginAsync.mockImplementation(async () => {
            doubles.facade.intent.set({ ...INTENT, nextAction: 'login' });
            await waitForAsyncTasksAsync();
        });
        const harness = createHarness({}, doubles);
        await settleAsync(harness);
        await expectAutomaticSignInSettledAsync(harness);
        expect(doubles.facade.beginAsync).toHaveBeenCalledExactlyOnceWith(false, null);
        expect(doubles.facade.completeAsync).toHaveBeenCalledExactlyOnceWith('login', 'ru', expect.any(String));
        expect(doubles.navigation.navigateToHomeAsync).toHaveBeenCalledOnce();
    });

    it.each(['onboarding', 'link'] as const)('keeps the %s action explicit for Mini App users', async nextAction => {
        const doubles = new TelegramAuthDoubles();
        doubles.telegram.claimAutomaticSignInAsync.mockResolvedValue(true);
        doubles.facade.beginAsync.mockImplementation(async () => {
            doubles.facade.intent.set({ ...INTENT, nextAction });
            await waitForAsyncTasksAsync();
        });
        const harness = createHarness({}, doubles);
        await settleAsync(harness);
        expect(doubles.facade.beginAsync).toHaveBeenCalledWith(false, null);
        expect(doubles.facade.completeAsync).not.toHaveBeenCalled();
        expect(doubles.navigation.navigateToHomeAsync).not.toHaveBeenCalled();
        await expectAutomaticSignInSettledAsync(harness);
    });
});

describe('Stored Telegram choices and failures', () => {
    it.each(['login', 'onboarding', 'link'] as const)('does not automatically consume a previously stored %s ticket', async nextAction => {
        const doubles = new TelegramAuthDoubles();
        doubles.facade.intent.set({ ...INTENT, nextAction });
        doubles.telegram.claimAutomaticSignInAsync.mockResolvedValue(true);
        const harness = createHarness({}, doubles);
        await settleAsync(harness);
        expect(doubles.telegram.claimAutomaticSignInAsync).not.toHaveBeenCalled();
        expect(doubles.facade.beginAsync).not.toHaveBeenCalled();
        expect(doubles.facade.completeAsync).not.toHaveBeenCalled();
    });

    it('shows the Telegram error without entering a password flow or retrying invalid proof', async () => {
        const doubles = new TelegramAuthDoubles();
        doubles.telegram.claimAutomaticSignInAsync.mockResolvedValue(true);
        doubles.facade.beginAsync.mockImplementation(async () => {
            doubles.facade.errorKey.set('AUTH.TELEGRAM.ERROR');
            await waitForAsyncTasksAsync();
        });
        const harness = createHarness({}, doubles);
        await settleAsync(harness);
        await settleAsync(harness);
        expect(doubles.facade.beginAsync).toHaveBeenCalledOnce();
        expect(doubles.facade.completeAsync).not.toHaveBeenCalled();
        expect(harness.root.querySelector('[role="alert"]')?.textContent).toContain('AUTH.TELEGRAM.ERROR');
        expect(harness.root.querySelector('fd-auth')).toBeNull();
        expect(doubles.navigation.navigateToHomeAsync).not.toHaveBeenCalled();
    });

    it('does not navigate to the diary when automatic completion fails', async () => {
        const doubles = new TelegramAuthDoubles();
        doubles.telegram.claimAutomaticSignInAsync.mockResolvedValue(true);
        doubles.facade.beginAsync.mockImplementation(async () => {
            doubles.facade.intent.set({ ...INTENT, nextAction: 'login' });
            await waitForAsyncTasksAsync();
        });
        doubles.facade.completeAsync.mockResolvedValue(false);
        const harness = createHarness({}, doubles);
        await settleAsync(harness);
        await expectAutomaticSignInSettledAsync(harness);
        expect(doubles.facade.completeAsync).toHaveBeenCalledOnce();
        expect(doubles.navigation.navigateToHomeAsync).not.toHaveBeenCalled();
        await expectAutomaticSignInSettledAsync(harness);
    });
});

describe('Mini App destinations and callbacks', () => {
    it('opens the requested settings after automatic login', async () => {
        const doubles = new TelegramAuthDoubles();
        doubles.telegram.claimAutomaticSignInAsync.mockResolvedValue(true);
        doubles.facade.beginAsync.mockImplementation(async () => {
            doubles.facade.intent.set({ ...INTENT, nextAction: 'login' });
            await waitForAsyncTasksAsync();
        });
        const harness = createHarness({ returnUrl: '/profile?tab=settings' }, doubles);
        await settleAsync(harness);
        await expectAutomaticSignInSettledAsync(harness);
        expect(doubles.navigation.navigateToReturnUrlAsync).toHaveBeenCalledWith('/profile?tab=settings');
        expect(doubles.navigation.navigateToHomeAsync).not.toHaveBeenCalled();
    });

    it.each([true, false])('keeps the destination through the required step, verifyEmail=%s', async verifyEmail => {
        const doubles = new TelegramAuthDoubles();
        doubles.auth.isAuthenticated.set(true);
        doubles.auth.requiresEmailVerification.set(verifyEmail);
        doubles.auth.mustChangePassword.set(!verifyEmail);
        doubles.telegram.claimAutomaticSignInAsync.mockResolvedValue(true);
        const returnUrl = '/profile?tab=settings';
        const harness = createHarness({ returnUrl }, doubles);
        await settleAsync(harness);
        if (verifyEmail) {
            expect(doubles.navigation.navigateToEmailVerificationPendingAsync).toHaveBeenCalledExactlyOnceWith({ returnUrl });
        } else {
            expect(doubles.navigation.navigateToRequiredPasswordChangeAsync).toHaveBeenCalledExactlyOnceWith(returnUrl);
        }
    });

    it.each([
        { label: 'has no requested destination', returnUrl: undefined },
        { label: 'requests an external destination', returnUrl: 'https://example.test/profile' },
    ])('opens the diary when a restored Mini App session $label', async ({ returnUrl }) => {
        const doubles = new TelegramAuthDoubles();
        doubles.auth.isAuthenticated.set(true);
        doubles.telegram.claimAutomaticSignInAsync.mockResolvedValue(true);
        const harness = createHarness({ returnUrl }, doubles);
        await settleAsync(harness);
        expect(doubles.facade.beginAsync).not.toHaveBeenCalled();
        expect(doubles.facade.completeAsync).not.toHaveBeenCalled();
        expect(doubles.preference.remember).not.toHaveBeenCalled();
        expect(doubles.navigation.navigateToHomeAsync).toHaveBeenCalledOnce();
        expect(doubles.navigation.navigateToReturnUrlAsync).not.toHaveBeenCalled();
    });

    it.each([{ code: 'code', state: 'state' }, { error: 'denied' }])(
        'preserves an explicit OAuth callback %s inside Telegram',
        async query => {
            const doubles = new TelegramAuthDoubles();
            doubles.telegram.claimAutomaticSignInAsync.mockResolvedValue(true);
            const harness = createHarness(query, doubles);
            await settleAsync(harness);
            expect(doubles.telegram.claimAutomaticSignInAsync).not.toHaveBeenCalled();
            expect(doubles.facade.beginAsync).not.toHaveBeenCalled();
            expect(doubles.facade.completeAsync).not.toHaveBeenCalled();
        },
    );
});

describe('Telegram authentication initialization', () => {
    it('offers another sign-in method during the scheduled configuration retry', async () => {
        const doubles = new TelegramAuthDoubles();
        doubles.facade.configurationStatus.set('AUTH.TELEGRAM.RETRYING');
        const returnUrl = '/profile?section=security';
        const harness = createHarness({ returnUrl }, doubles);
        expect(harness.root.querySelector('[role="status"]')?.textContent).toContain('AUTH.TELEGRAM.RETRYING');
        await clickAsync(harness, 'AUTH.TELEGRAM.OTHER_METHODS');
        expect(doubles.navigation.navigateToAuthAsync).toHaveBeenCalledWith('login', returnUrl);
    });

    it('keeps loading visible until configuration is ready after restoring the intent', async () => {
        const doubles = new TelegramAuthDoubles();
        let finishLoading: (() => void) | undefined;
        doubles.facade.loadConfigurationAsync.mockReturnValue(
            new Promise<void>(resolve => {
                finishLoading = resolve;
            }),
        );
        const harness = createHarness({}, doubles);
        expect(harness.root.querySelector('[role="status"]')?.textContent).toContain('COMMON.LOADING');
        expect(doubles.facade.restoreIntent).toHaveBeenCalledOnce();
        expect(doubles.backupEmail.handleCallbackAsync).not.toHaveBeenCalled();
        expect(doubles.browser.replaceCurrentUrl).not.toHaveBeenCalled();
        expect(harness.root.textContent).not.toContain('AUTH.TELEGRAM.CONTINUE');
        finishLoading?.();
        await settleAsync(harness);
        expect(harness.root.querySelector('[role="status"]')).toBeNull();
        expect(button(harness, 'AUTH.TELEGRAM.CONTINUE').disabled).toBe(false);
    });

    it.each([null, { ...CONFIGURATION, loginEnabled: false }])(
        'offers other sign-in methods for unavailable configuration %s',
        async config => {
            const doubles = new TelegramAuthDoubles();
            doubles.facade.configuration.set(config);
            const harness = createHarness({}, doubles);
            await settleAsync(harness);
            expect(harness.root.textContent).toContain('AUTH.TELEGRAM.UNAVAILABLE');
            await clickAsync(harness, 'AUTH.TELEGRAM.OTHER_METHODS');
            expect(doubles.navigation.navigateToAuthAsync).toHaveBeenCalledWith('login', undefined);
            expect(doubles.facade.beginAsync).not.toHaveBeenCalled();
        },
    );

    it.each([false, true])('starts the Telegram flow with the current authenticated state %s', async authenticated => {
        const doubles = new TelegramAuthDoubles();
        doubles.auth.isAuthenticated.set(authenticated);
        const harness = createHarness({}, doubles);
        await settleAsync(harness);
        await clickAsync(harness, 'AUTH.TELEGRAM.CONTINUE');
        expect(doubles.facade.beginAsync).toHaveBeenCalledWith(authenticated, null);
        expect(doubles.users.getInfo).toHaveBeenCalledTimes(authenticated ? 1 : 0);
    });

    it('replaces actions with loading feedback while the facade is busy', async () => {
        const harness = await createIntentHarnessAsync('login');
        harness.facade.busy.set(true);
        harness.fixture.detectChanges();
        expect(harness.root.querySelector('[role="status"]')?.textContent).toContain('COMMON.LOADING');
        expect(harness.root.textContent).not.toContain('AUTH.TELEGRAM.SIGN_IN');
        expect(harness.facade.completeAsync).not.toHaveBeenCalled();
    });
});

describe('Telegram saved destinations', () => {
    it('retains the saved destination after a cancellation when switching to another method', async () => {
        const doubles = new TelegramAuthDoubles();
        doubles.facade.takeRedirect.mockReturnValue('/profile?section=security');
        const harness = createHarness({ error: 'access_denied', state: 'attempt' }, doubles);
        await expectAutomaticSignInSettledAsync(harness);
        expect(harness.facade.takeRedirect).toHaveBeenCalledExactlyOnceWith('attempt');
        await clickAsync(harness, 'AUTH.TELEGRAM.OTHER_METHODS');
        expect(harness.navigation.navigateToAuthAsync).toHaveBeenCalledExactlyOnceWith('login', '/profile?section=security');
    });

    it('preserves the destination of a reloaded ticket through the required verification step', async () => {
        const doubles = new TelegramAuthDoubles();
        doubles.facade.restoreIntent.mockReturnValue('/profile?section=security');
        doubles.facade.intent.set({ ...INTENT, nextAction: 'login' });
        doubles.auth.requiresEmailVerification.set(true);
        const harness = createHarness({}, doubles);
        await settleAsync(harness);
        await clickAsync(harness, 'AUTH.TELEGRAM.SIGN_IN');
        expect(harness.navigation.navigateToEmailVerificationPendingAsync).toHaveBeenCalledExactlyOnceWith({
            returnUrl: '/profile?section=security',
        });
    });
});

describe('Telegram OAuth callbacks', () => {
    it.each(['completed', 'failed'])('handles unlink confirmation as %s without starting login or linking', async result => {
        const doubles = new TelegramAuthDoubles();
        doubles.unlink.handleCallbackAsync.mockResolvedValue(result);
        const harness = createHarness({ code: 'unlink-code', state: 'unlink-state' }, doubles);
        await settleAsync(harness);
        expect(doubles.unlink.handleCallbackAsync).toHaveBeenCalledWith('unlink-code', 'unlink-state', false);
        expect(doubles.backupEmail.handleCallbackAsync).not.toHaveBeenCalled();
        expect(doubles.facade.exchangeAsync).not.toHaveBeenCalled();
        expect(doubles.facade.beginAsync).not.toHaveBeenCalled();
        if (result === 'completed') {
            expect(doubles.toast.success).toHaveBeenCalledWith('USER_MANAGE.TELEGRAM_UNLINK_SUCCESS');
            expect(doubles.auth.onLogoutAsync).toHaveBeenCalledWith(true);
            expect(doubles.navigation.navigateToProfileAsync).not.toHaveBeenCalled();
        } else {
            expect(doubles.auth.onLogoutAsync).not.toHaveBeenCalled();
            expect(doubles.navigation.navigateToProfileAsync).toHaveBeenCalledOnce();
        }
    });

    it('cleans callback parameters before exchanging the code and loads configuration after exchange', async () => {
        const query = { code: 'oauth-code', state: 'oauth-state' };
        const replace = trackCallbackLocation(query);
        const harness = createHarness(query, new TelegramAuthDoubles(), 'native');
        await settleAsync(harness);
        expect(replace).toHaveBeenCalledExactlyOnceWith({}, '', '/auth/telegram');
        expect(window.location.pathname).toBe('/auth/telegram');
        expect(window.location.search).toBe('');
        expect(harness.backupEmail.handleCallbackAsync).toHaveBeenCalledWith('oauth-code', 'oauth-state', false);
        expect(harness.facade.exchangeAsync).toHaveBeenCalledWith('oauth-code', 'oauth-state', null);
        expect(replace).toHaveBeenCalledBefore(harness.backupEmail.handleCallbackAsync);
        expect(harness.facade.exchangeAsync).toHaveBeenCalledBefore(harness.facade.loadConfigurationAsync);
        expect(harness.facade.restoreIntent).not.toHaveBeenCalled();
        await expectAutomaticSignInSettledAsync(harness);
        expect(harness.root.querySelector('[role="status"]')).toBeNull();
    });

    it.each([
        { query: { code: 'oauth-code' }, code: 'oauth-code', state: null, denied: false },
        { query: { state: 'oauth-state' }, code: null, state: 'oauth-state', denied: false },
        {
            query: { code: 'oauth-code', state: 'oauth-state', error: 'access_denied' },
            code: 'oauth-code',
            state: 'oauth-state',
            denied: true,
        },
        { query: { error: '' }, code: null, state: null, denied: true },
    ])('renders cancellation and cleans the URL for an incomplete or denied callback: $query', async ({ query, code, state, denied }) => {
        const harness = createHarness(query);
        await settleAsync(harness);
        await expectAutomaticSignInSettledAsync(harness);
        expect(harness.backupEmail.handleCallbackAsync).toHaveBeenCalledWith(code, state, denied);
        expect(harness.browser.replaceCurrentUrl).toHaveBeenCalledWith('/auth/telegram');
        expect(harness.root.querySelector('[role="alert"]')?.textContent).toContain('AUTH.TELEGRAM.CANCELLED');
        expect(harness.facade.exchangeAsync).not.toHaveBeenCalled();
        expect(harness.facade.restoreIntent).not.toHaveBeenCalled();
        expect(harness.facade.loadConfigurationAsync).toHaveBeenCalledOnce();
        expect(button(harness, 'AUTH.TELEGRAM.CONTINUE').disabled).toBe(false);
    });

    it.each([false, true])('returns a handled backup-email callback to the profile, denied=%s', async denied => {
        const doubles = new TelegramAuthDoubles();
        doubles.backupEmail.handleCallbackAsync.mockResolvedValue(true);
        const query = denied ? { error: 'access_denied' } : { code: 'backup-code', state: 'backup-state' };
        const harness = createHarness(query, doubles);
        await settleAsync(harness);
        expect(doubles.browser.replaceCurrentUrl).toHaveBeenCalledWith('/auth/telegram');
        expect(doubles.backupEmail.handleCallbackAsync).toHaveBeenCalledWith(
            denied ? null : 'backup-code',
            denied ? null : 'backup-state',
            denied,
        );
        expect(doubles.navigation.navigateToProfileAsync).toHaveBeenCalledOnce();
        expect(doubles.facade.exchangeAsync).not.toHaveBeenCalled();
        expect(doubles.facade.restoreIntent).not.toHaveBeenCalled();
        expect(doubles.facade.loadConfigurationAsync).not.toHaveBeenCalled();
        expect(doubles.navigation.navigateToHomeAsync).not.toHaveBeenCalled();
    });
});

describe('Telegram callback URL recovery', () => {
    it.each(['throws', 'returns unchanged'])('offers another sign-in method when browser History %s', async outcome => {
        const query = { code: 'oauth-code', state: 'oauth-state' };
        const replace = trackCallbackLocation(query);
        const unclearedSearch = window.location.search;
        replace.mockImplementationOnce(() => {
            if (outcome === 'throws') {
                throw new DOMException('History update refused', 'SecurityError');
            }
        });
        const doubles = new TelegramAuthDoubles();
        doubles.facade.configuration.set(null);
        const harness = createHarness(query, doubles, 'native');

        await settleAsync(harness);

        expect(replace).toHaveBeenCalledExactlyOnceWith({}, '', '/auth/telegram');
        expect(window.location.search).toBe(unclearedSearch);
        expect(harness.facade.exchangeAsync).not.toHaveBeenCalled();
        expect(harness.unlink.handleCallbackAsync).not.toHaveBeenCalled();
        expect(harness.backupEmail.handleCallbackAsync).not.toHaveBeenCalled();
        expect(harness.facade.loadConfigurationAsync).not.toHaveBeenCalled();
        expect(harness.telegram.claimAutomaticSignInAsync).not.toHaveBeenCalled();
        expect(harness.root.querySelector('[role="alert"]')?.textContent).toContain('AUTH.TELEGRAM.VERIFICATION_FAILED');
        expect(harness.root.querySelector('[role="status"]')).toBeNull();

        await clickAsync(harness, 'AUTH.TELEGRAM.OTHER_METHODS');
        expect(harness.navigation.navigateToAuthAsync).toHaveBeenCalledExactlyOnceWith('login', undefined);
    });
});

describe('Telegram action completion', () => {
    it('submits the explicit login action with the current language and selected timezone', async () => {
        const harness = await createIntentHarnessAsync('login');
        harness.fixture.componentInstance['registrationModel'].set({ timeZoneId: 'Asia/Tbilisi' });
        await clickAsync(harness, 'AUTH.TELEGRAM.SIGN_IN');
        expect(harness.facade.completeAsync).toHaveBeenCalledWith('login', 'ru', 'Asia/Tbilisi');
        expect(harness.preference.remember).toHaveBeenCalledExactlyOnceWith('telegram');
        expect(harness.navigation.navigateToHomeAsync).toHaveBeenCalledOnce();
    });

    it('stays on the page when completion fails and renders the facade error', async () => {
        const harness = await createIntentHarnessAsync('login');
        harness.facade.completeAsync.mockImplementation(async (): Promise<boolean> => {
            harness.facade.errorKey.set('AUTH.TELEGRAM.EXPIRED');
            await waitForAsyncTasksAsync();
            return false;
        });
        await clickAsync(harness, 'AUTH.TELEGRAM.SIGN_IN');
        expect(harness.root.querySelector('[role="alert"]')?.textContent).toContain('AUTH.TELEGRAM.EXPIRED');
        expect(harness.preference.remember).not.toHaveBeenCalled();
        expect(harness.navigation.navigateToHomeAsync).not.toHaveBeenCalled();
        expect(harness.navigation.navigateToEmailVerificationPendingAsync).not.toHaveBeenCalled();
        expect(harness.navigation.navigateToRequiredPasswordChangeAsync).not.toHaveBeenCalled();
    });

    it.each([
        { verifyEmail: true, changePassword: true, destination: 'navigateToEmailVerificationPendingAsync' },
        { verifyEmail: false, changePassword: true, destination: 'navigateToRequiredPasswordChangeAsync' },
        { verifyEmail: false, changePassword: false, destination: 'navigateToHomeAsync' },
    ] as const)(
        'redirects completed login using session restrictions: $destination',
        async ({ verifyEmail, changePassword, destination }) => {
            const harness = await createIntentHarnessAsync('login');
            harness.facade.completeAsync.mockImplementation(async (): Promise<boolean> => {
                await waitForAsyncTasksAsync();
                harness.auth.requiresEmailVerification.set(verifyEmail);
                harness.auth.mustChangePassword.set(changePassword);
                return true;
            });
            await clickAsync(harness, 'AUTH.TELEGRAM.SIGN_IN');
            expect(harness.navigation[destination]).toHaveBeenCalledOnce();
            expect(harness.navigation.navigateToEmailVerificationPendingAsync).toHaveBeenCalledTimes(verifyEmail ? 1 : 0);
            expect(harness.navigation.navigateToRequiredPasswordChangeAsync).toHaveBeenCalledTimes(!verifyEmail && changePassword ? 1 : 0);
            expect(harness.navigation.navigateToHomeAsync).toHaveBeenCalledTimes(!verifyEmail && !changePassword ? 1 : 0);
        },
    );

    it('waits for the signed-in user before enabling explicit account linking', async () => {
        const doubles = new TelegramAuthDoubles();
        doubles.auth.isAuthenticated.set(true);
        doubles.facade.intent.set(INTENT);
        const harness = createHarness({}, doubles);
        await settleAsync(harness);
        expect(button(harness, 'AUTH.TELEGRAM.LINK').disabled).toBe(true);
        button(harness, 'AUTH.TELEGRAM.LINK').click();
        expect(doubles.facade.completeAsync).not.toHaveBeenCalled();
        doubles.users.user.set(USER);
        await settleAsync(harness);
        expect(harness.root.querySelector('strong')?.textContent).toBe('Alex Smith');
        expect(button(harness, 'AUTH.TELEGRAM.LINK').disabled).toBe(false);
        await clickAsync(harness, 'AUTH.TELEGRAM.LINK');
        expect(doubles.facade.completeAsync).toHaveBeenCalledWith('link', 'ru', expect.any(String));
        expect(doubles.preference.remember).not.toHaveBeenCalled();
        expect(doubles.navigation.navigateToHomeAsync).toHaveBeenCalledOnce();
    });
});

describe('Telegram linking account labels', () => {
    it.each([
        { email: 'nameless@example.test', label: 'nameless@example.test' },
        { email: null, label: 'AUTH.TELEGRAM.CURRENT_ACCOUNT' },
    ])('shows $label before confirming the link when the profile has no name', async ({ email, label }) => {
        const doubles = new TelegramAuthDoubles();
        doubles.auth.isAuthenticated.set(true);
        doubles.facade.intent.set(INTENT);
        const harness = createHarness({}, doubles);
        await settleAsync(harness);
        expect(button(harness, 'AUTH.TELEGRAM.LINK').disabled).toBe(true);

        doubles.users.user.set({ ...USER, firstName: ' ', lastName: undefined, email });
        await settleAsync(harness);

        expect(harness.root.querySelector('strong')?.textContent).toBe(label);
        expect(button(harness, 'AUTH.TELEGRAM.LINK').disabled).toBe(false);
        expect(doubles.facade.completeAsync).not.toHaveBeenCalled();
    });
});

describe('Telegram registration', () => {
    it('registers with the browser time zone when the rendered default is retained', async () => {
        const timeZoneId = new Intl.DateTimeFormat().resolvedOptions().timeZone;
        const harness = await createIntentHarnessAsync();
        const control = harness.root.querySelector<HTMLButtonElement>('fd-ui-select button[aria-haspopup="listbox"]');

        expect(control?.textContent.trim()).toContain(`${timeZoneId.replaceAll('_', ' ')} (UTC`);
        expect(harness.facade.completeAsync).not.toHaveBeenCalled();

        await clickAsync(harness, 'AUTH.TELEGRAM.CREATE');

        expect(harness.facade.completeAsync).toHaveBeenCalledExactlyOnceWith('register', 'ru', timeZoneId);
    });

    it('uses the selected timezone for explicit registration', async () => {
        const harness = await createIntentHarnessAsync();
        const select = harness.fixture.debugElement.query(By.directive(FdUiSelectComponent))
            .componentInstance as FdUiSelectComponent<string>;
        select.value.set('Asia/Tbilisi');
        await settleAsync(harness);
        expect(button(harness, 'AUTH.TELEGRAM.CREATE').disabled).toBe(false);
        await clickAsync(harness, 'AUTH.TELEGRAM.CREATE');
        expect(harness.facade.completeAsync).toHaveBeenCalledWith('register', 'ru', 'Asia/Tbilisi');
        expect(harness.preference.remember).toHaveBeenCalledExactlyOnceWith('telegram');
    });

    it('explains a missing timezone and blocks invalid registration requests', async () => {
        const harness = await createIntentHarnessAsync();
        harness.fixture.componentInstance['registrationForm'].timeZoneId().value.set('');
        await settleAsync(harness);
        expect(button(harness, 'AUTH.TELEGRAM.CREATE').disabled).toBe(false);
        button(harness, 'AUTH.TELEGRAM.CREATE').click();
        harness.fixture.componentInstance['complete']('register');
        await settleAsync(harness);
        expect(harness.fixture.componentInstance['registrationForm'].timeZoneId().touched()).toBe(true);
        expect(harness.facade.completeAsync).not.toHaveBeenCalled();
        expect(harness.navigation.navigateToHomeAsync).not.toHaveBeenCalled();
    });

    it('filters timezone choices from the rendered search while keeping the selected timezone available', async () => {
        const harness = await createIntentHarnessAsync();
        const select = harness.fixture.debugElement.query(By.directive(FdUiSelectComponent))
            .componentInstance as FdUiSelectComponent<string>;
        select.value.set('UTC');
        await settleAsync(harness);
        const search = harness.root.querySelector<HTMLInputElement>('fd-ui-input input');
        expect(search).not.toBeNull();
        if (search === null) {
            throw new Error('Timezone search is missing.');
        }
        search.value = '  tbilisi  ';
        search.dispatchEvent(new Event('input', { bubbles: true }));
        await settleAsync(harness);
        expect(select.options().map(option => option.value)).toEqual(['Asia/Tbilisi', 'UTC']);
        expect(button(harness, 'AUTH.TELEGRAM.CREATE').disabled).toBe(false);
    });

    it('keeps existing-account sign-in available when registration is disabled', async () => {
        const harness = await createIntentHarnessAsync();
        harness.facade.configuration.set({ ...CONFIGURATION, registrationEnabled: false });
        await settleAsync(harness);
        expect(harness.root.querySelector('fd-ui-select')).toBeNull();
        expect(harness.root.textContent).not.toContain('AUTH.TELEGRAM.CREATE');
        await clickAsync(harness, 'AUTH.TELEGRAM.EXISTING');
        expect(harness.root.querySelector('fd-auth')).not.toBeNull();
        expect(harness.facade.completeAsync).not.toHaveBeenCalled();
    });
});

it('registers with a rendered fallback timezone when the browser cannot enumerate zones', async () => {
    stubScrollIntoView();
    const detectedLabel = new Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll('_', ' ');
    const enumeration = Object.getOwnPropertyDescriptor(Intl, 'supportedValuesOf');
    expect(Reflect.deleteProperty(Intl, 'supportedValuesOf')).toBe(true);
    try {
        const harness = await createIntentHarnessAsync();
        const control = harness.root.querySelector<HTMLButtonElement>('fd-ui-select button[aria-haspopup="listbox"]');
        if (control === null) {
            throw new Error('Timezone selector is missing.');
        }
        control.click();
        await settleAsync(harness);

        const listbox = document.getElementById(control.getAttribute('aria-controls') ?? '');
        const options = [...(listbox?.querySelectorAll<HTMLButtonElement>('button[role="option"]') ?? [])];
        expect(options.map(option => option.textContent.trim().split(' (')[0])).toEqual([...new Set([detectedLabel, 'UTC'])].sort());
        expect(options.find(option => option.getAttribute('aria-selected') === 'true')?.textContent.trim()).toContain(
            `${detectedLabel} (UTC`,
        );
        const utc = options.find(option => /^UTC \(UTC(?:\+00:00)?\)$/u.test(option.textContent.trim()));
        if (utc === undefined) {
            throw new Error('The UTC fallback is missing.');
        }
        const utcLabel = utc.textContent.trim();
        utc.click();
        await settleAsync(harness);
        expect(control.textContent.trim()).toBe(utcLabel);
        expect(harness.facade.completeAsync).not.toHaveBeenCalled();

        await clickAsync(harness, 'AUTH.TELEGRAM.CREATE');
        expect(harness.facade.completeAsync).toHaveBeenCalledExactlyOnceWith('register', 'ru', 'UTC');
    } finally {
        if (enumeration !== undefined) {
            Object.defineProperty(Intl, 'supportedValuesOf', enumeration);
        }
    }
});

describe('Telegram existing-account choices', () => {
    it('keeps sign-in inline so the pending Telegram choice remains available', async () => {
        const harness = await createIntentHarnessAsync('link');
        expect(harness.root.textContent).not.toContain('AUTH.TELEGRAM.CREATE');
        await clickAsync(harness, 'AUTH.TELEGRAM.EXISTING');
        const signIn = harness.fixture.debugElement.query(By.directive(ExistingAuthStubComponent))
            .componentInstance as ExistingAuthStubComponent;
        expect(signIn.inlineSignIn()).toBe(true);
        expect(signIn.existingAccountSignIn()).toBe(true);
        expect(signIn.initialReturnUrl()).toBeNull();
        expect(signIn.hideTelegram()).toBe(true);
        const pending = TestBed.inject(PendingEmailCodeService);
        pending.save({ address: 'reader@example.test', sentAt: Date.now(), linking: true, existingAccountOnly: true });
        expect(pending.read(true)?.address).toBe('reader@example.test');
        await clickAsync(harness, 'AUTH.TELEGRAM.BACK_TO_CHOICE');
        expect(pending.read(true)).toBeNull();
        expect(harness.root.querySelector('fd-auth')).toBeNull();
        expect(button(harness, 'AUTH.TELEGRAM.EXISTING')).toBeDefined();
        expect(harness.facade.clearIntent).not.toHaveBeenCalled();
        expect(harness.facade.completeAsync).not.toHaveBeenCalled();
    });

    it('returns from inline sign-in to explicit linking and only then opens the original page', async () => {
        const doubles = new TelegramAuthDoubles();
        doubles.facade.intent.set({ ...INTENT, nextAction: 'link' });
        const returnUrl = '/profile?section=security';
        const harness = createHarness({ returnUrl }, doubles);
        await settleAsync(harness);
        await clickAsync(harness, 'AUTH.TELEGRAM.EXISTING');
        harness.users.user.set(USER);
        harness.auth.isAuthenticated.set(true);
        await settleAsync(harness);
        expect(harness.root.querySelector('fd-auth')).toBeNull();
        expect(harness.users.getInfo).toHaveBeenCalledOnce();
        expect(button(harness, 'AUTH.TELEGRAM.LINK').disabled).toBe(false);
        expect(harness.facade.completeAsync).not.toHaveBeenCalled();
        expect(harness.navigation.navigateToReturnUrlAsync).not.toHaveBeenCalled();

        await clickAsync(harness, 'AUTH.TELEGRAM.LINK');
        expect(harness.facade.completeAsync).toHaveBeenCalledExactlyOnceWith('link', 'ru', expect.any(String));
        expect(harness.navigation.navigateToReturnUrlAsync).toHaveBeenCalledExactlyOnceWith(returnUrl);
        expect(harness.preference.remember).not.toHaveBeenCalled();
    });

    it('clears the intent and stale error when starting over', async () => {
        const harness = await createIntentHarnessAsync();
        harness.facade.errorKey.set('AUTH.TELEGRAM.EXPIRED');
        await settleAsync(harness);
        await clickAsync(harness, 'AUTH.TELEGRAM.START_OVER');
        expect(harness.facade.clearIntent).toHaveBeenCalledOnce();
        expect(harness.root.querySelector('[role="alert"]')).toBeNull();
        expect(button(harness, 'AUTH.TELEGRAM.CONTINUE')).toBeDefined();
        expect(harness.root.textContent).not.toContain('AUTH.TELEGRAM.CREATE');
        expect(harness.facade.beginAsync).not.toHaveBeenCalled();
        expect(harness.facade.completeAsync).not.toHaveBeenCalled();
    });
});

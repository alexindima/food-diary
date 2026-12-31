import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../../services/auth.service';
import type { AuthResponse } from '../../../shared/auth/auth.data';
import { AuthCookieSessionService } from '../../../shared/auth/auth-cookie-session.service';
import { telegramLoginTicket, telegramOAuthCode, telegramOAuthState } from '../../../shared/auth/telegram-oidc-values';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { BrowserStorageService } from '../../../shared/platform/browser-storage.service';
import { BrowserWindowService } from '../../../shared/platform/browser-window.service';
import { TelegramAuthService, TelegramConfigurationRateLimitError } from '../api/telegram-auth.service';
import type { TelegramIntent } from '../models/telegram-auth.data';
import { TelegramAuthFacade } from './telegram-auth.facade';

const FUTURE_EXPIRY = '2099-01-01T00:00:00Z';
const TICKET = telegramLoginTicket('abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG');
const intent: TelegramIntent = { ticket: TICKET, nextAction: 'onboarding', expiresAtUtc: FUTURE_EXPIRY };
const response: AuthResponse = {
    accessToken: 'access',
    user: {
        id: entityId<'user'>('user'),
        email: null,
        hasPassword: false,
        isActive: true,
        isEmailConfirmed: false,
        pushNotificationsEnabled: false,
        fastingPushNotificationsEnabled: false,
        socialPushNotificationsEnabled: false,
        fastingCheckInReminderHours: 1,
        fastingCheckInFollowUpReminderHours: 1,
    },
};

const api = {
    configuration: vi.fn(),
    beginMiniApp: vi.fn<TelegramAuthService['beginMiniApp']>(),
    startOidc: vi.fn(),
    exchange: vi.fn(),
    complete: vi.fn(),
};
const auth = { acceptExternalAuthentication: vi.fn() };
const browser = { getTelegramInitData: vi.fn(), getHref: vi.fn(), open: vi.fn(), runWithLockAsync };
const storage = { getItem: vi.fn(), getJson: vi.fn(), setJson: vi.fn(), removeItem: vi.fn() };
let facade: TelegramAuthFacade;

beforeEach(() => {
    vi.resetAllMocks();
    browser.getHref.mockReturnValue(null);
    storage.getItem.mockReturnValue(null);
    TestBed.configureTestingModule({
        providers: [
            TelegramAuthFacade,
            { provide: TelegramAuthService, useValue: api },
            { provide: AuthService, useValue: auth },
            { provide: BrowserWindowService, useValue: browser },
            { provide: BrowserStorageService, useValue: storage },
        ],
    });
    facade = TestBed.inject(TelegramAuthFacade);
});

describe('TelegramAuthFacade configuration and callback errors', () => {
    it('reports unavailability without retrying when the wait exceeds the browser timer limit', async () => {
        const rateLimit = vi.fn(() => new TelegramConfigurationRateLimitError(Date.parse(FUTURE_EXPIRY)));
        api.configuration.mockReturnValueOnce(throwError(rateLimit));

        await facade.loadConfigurationAsync();

        expect(rateLimit).toHaveBeenCalledTimes(1);
        expect(facade.configuration()).toBeNull();
        expect(facade.configurationStatus()).toBe('AUTH.TELEGRAM.UNAVAILABLE');
    });

    it('clears a previously loaded configuration when refreshing it fails', async () => {
        const configuration = { loginEnabled: true, registrationEnabled: true, oidcEnabled: true };
        api.configuration.mockReturnValueOnce(of(configuration)).mockReturnValueOnce(throwError(() => new Error('Offline')));

        await facade.loadConfigurationAsync();
        expect(facade.configuration()).toEqual(configuration);

        await facade.loadConfigurationAsync();
        expect(facade.configuration()).toBeNull();
    });

    it('distinguishes a cancelled callback from failed verification until the intent is cleared', () => {
        facade.reportCallbackFailure('cancelled');
        expect(facade.errorKey()).toBe('AUTH.TELEGRAM.CANCELLED');

        facade.clearIntent();
        expect(facade.errorKey()).toBeNull();
    });
});

describe('TelegramAuthFacade', () => {
    it('preserves a checked Mini App proof for the explicit registration or link action', async () => {
        browser.getTelegramInitData.mockReturnValue('signed-init-data');
        api.beginMiniApp.mockReturnValue(of(intent));
        await facade.beginAsync(false);
        expect(api.beginMiniApp).toHaveBeenCalledWith('signed-init-data', false);
        expect(facade.intent()).toEqual(intent);
        expect(api.complete).not.toHaveBeenCalled();
        expect(storage.setJson).toHaveBeenCalledWith('session', 'fooddiary.telegram.intent', intent);
    });

    it('restores the onboarding ticket without silently linking the signed-in account', () => {
        storage.getJson.mockReturnValue(intent);
        facade.restoreIntent();
        expect(facade.intent()).toEqual(intent);
        expect(api.complete).not.toHaveBeenCalled();
    });

    it('removes an expired ticket', () => {
        storage.getJson.mockReturnValue({ ...intent, expiresAtUtc: '2000-01-01T00:00:00Z' });
        facade.restoreIntent();
        expect(facade.intent()).toBeNull();
        expect(storage.removeItem).toHaveBeenCalled();
    });

    it('rejects an unexpected authorization origin', async () => {
        browser.getTelegramInitData.mockReturnValue(null);
        api.startOidc.mockReturnValue(of({ authorizationUrl: 'https://attacker.example/auth' }));
        await facade.beginAsync(false);
        expect(browser.open).not.toHaveBeenCalled();
        expect(facade.errorKey()).toBe('AUTH.TELEGRAM.ERROR');
    });

    it('does not claim that a failed provider exchange expired', async () => {
        api.exchange.mockReturnValue(throwError(() => new Error('Provider metadata could not be read')));
        await facade.exchangeAsync(telegramOAuthCode('code'), telegramOAuthState('state'));
        expect(facade.errorKey()).toBe('AUTH.TELEGRAM.VERIFICATION_FAILED');
        expect(facade.intent()).toBeNull();
        expect(facade.busy()).toBe(false);
    });

    it('accepts a Telegram-only session and clears the used ticket', async () => {
        storage.getJson.mockReturnValue(intent);
        facade.restoreIntent();
        api.complete.mockReturnValue(of(response));
        expect(await facade.completeAsync('register', 'ru', 'Asia/Tbilisi')).toBe(true);
        expect(api.complete).toHaveBeenCalledWith(TICKET, 'register', 'ru', 'Asia/Tbilisi');
        expect(auth.acceptExternalAuthentication).toHaveBeenCalledWith(response);
        expect(facade.intent()).toBeNull();
    });
});

describe('TelegramAuthFacade explicit action admission', () => {
    it('rejects a restored ticket at its exact expiry without entering the cookie session', async () => {
        const cookieSession = vi.spyOn(TestBed.inject(AuthCookieSessionService), 'run');
        const expiresAt = Date.parse(intent.expiresAtUtc);
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            vi.setSystemTime(expiresAt - 1);
            storage.getJson.mockReturnValue(intent);
            facade.restoreIntent();
            expect(facade.intent()).toEqual(intent);
            expect(facade.errorKey()).toBeNull();

            vi.setSystemTime(expiresAt);
            await expect(facade.completeAsync('register', 'ru', 'UTC')).resolves.toBe(false);
            expect(facade.errorKey()).toBe('AUTH.TELEGRAM.EXPIRED');
            expect(facade.busy()).toBe(false);
            expect(cookieSession).not.toHaveBeenCalled();
            expect(api.complete).not.toHaveBeenCalled();
            expect(auth.acceptExternalAuthentication).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
            cookieSession.mockRestore();
        }
    });
});

describe('Telegram sign-in request lifetime', () => {
    it('discards a Mini App intent returned after the sign-in scope closes', async () => {
        const pending = new Subject<TelegramIntent>();
        browser.getTelegramInitData.mockReturnValue('signed-init-data');
        api.beginMiniApp.mockReturnValue(pending);
        const start = facade.beginAsync(false);
        await vi.waitFor(() => {
            expect(pending.observed).toBe(true);
        });
        TestBed.resetTestingModule();
        pending.next(intent);
        await start;
        expect(facade.intent()).toBeNull();
        expect(storage.setJson).not.toHaveBeenCalled();
    });

    it('does not redirect a different page after the original OIDC request has been abandoned', async () => {
        const pending = new Subject<{ authorizationUrl: string }>();
        browser.getTelegramInitData.mockReturnValue(null);
        api.startOidc.mockReturnValue(pending);
        const start = facade.beginAsync(false, '/dashboard');
        await vi.waitFor(() => {
            expect(pending.observed).toBe(true);
        });
        TestBed.resetTestingModule();
        pending.next({ authorizationUrl: 'https://oauth.telegram.org/auth?state=attempt' });
        await start;
        expect(browser.open).not.toHaveBeenCalled();
        expect(storage.setJson).not.toHaveBeenCalled();
    });

    it('keeps the first Mini App start while a duplicate action arrives during its SDK request', async () => {
        const pending = new Subject<TelegramIntent>();
        browser.getTelegramInitData.mockReturnValue('signed-init-data');
        api.beginMiniApp.mockReturnValueOnce(pending).mockReturnValue(of({ ...intent, nextAction: 'link' }));
        const first = facade.beginAsync(false);
        try {
            await vi.waitFor(() => {
                expect(api.beginMiniApp).toHaveBeenCalledExactlyOnceWith('signed-init-data', false);
                expect(pending.observed).toBe(true);
            });
            expect(facade.busy()).toBe(true);

            await facade.beginAsync(true);
            expect(api.beginMiniApp).toHaveBeenCalledTimes(1);
            expect(pending.observed).toBe(true);
            expect(facade.busy()).toBe(true);
            expect(facade.intent()).toBeNull();
            expect(storage.setJson).not.toHaveBeenCalled();
            pending.next(intent);
        } finally {
            pending.complete();
            await first;
        }

        expect(facade.intent()).toEqual(intent);
        expect(storage.setJson).toHaveBeenCalledExactlyOnceWith('session', 'fooddiary.telegram.intent', intent);
        expect(facade.busy()).toBe(false);
        expect(facade.errorKey()).toBeNull();
        expect(api.startOidc).not.toHaveBeenCalled();
        expect(api.complete).not.toHaveBeenCalled();
        expect(browser.open).not.toHaveBeenCalled();
    });
});

describe('Telegram browser sign-in destination', () => {
    const destination = '/recipes?tab=saved#list';
    const state = telegramOAuthState('attempt');
    const receiptKey = 'fooddiary.telegram.redirect';
    const intentKey = 'fooddiary.telegram.intent';

    beforeEach(() => {
        const session = new Map<string, unknown>();
        storage.setJson.mockImplementation((_scope: string, key: string, value: unknown) => {
            session.set(key, value);
        });
        storage.getJson.mockImplementation((_scope: string, key: string) => session.get(key));
        storage.removeItem.mockImplementation((_scope: string, key: string) => session.delete(key));
        browser.getTelegramInitData.mockReturnValue(null);
        api.startOidc.mockReturnValue(of({ authorizationUrl: 'https://oauth.telegram.org/auth?state=attempt' }));
    });

    it('takes the matching route once and keeps it only while the exchanged choice is valid', async () => {
        await facade.beginAsync(false, destination);
        expect(browser.open).toHaveBeenCalledExactlyOnceWith('https://oauth.telegram.org/auth?state=attempt', '_self');
        const route = facade.takeRedirect(state);
        expect(route).toBe(destination);
        expect(facade.takeRedirect(state)).toBeNull();

        api.exchange.mockReturnValueOnce(of(intent));
        await facade.exchangeAsync(telegramOAuthCode('code'), state, route);
        expect(facade.restoreIntent()).toBe(destination);
        expect(facade.intent()?.ticket).toBe(TICKET);
        facade.clearIntent();
        expect(facade.restoreIntent()).toBeNull();
    });

    it('discards a superseded or mismatched attempt', async () => {
        await facade.beginAsync(false, destination);
        expect(facade.takeRedirect(telegramOAuthState('different'))).toBeNull();
        expect(facade.takeRedirect(state)).toBeNull();
        await facade.beginAsync(false, destination);
        await facade.beginAsync(false);
        expect(facade.takeRedirect(state)).toBeNull();
    });

    it('drops an expired redirect or ticket and rechecks local destinations after reload', () => {
        const tenMinutesMs = 600_000;
        storage.setJson('session', receiptKey, { state, returnUrl: destination, startedAt: Date.now() - tenMinutesMs });
        expect(facade.takeRedirect(state)).toBeNull();
        storage.setJson('session', receiptKey, { state, returnUrl: '//other.example', startedAt: Date.now() });
        expect(facade.takeRedirect(state)).toBeNull();
        storage.setJson('session', intentKey, { ...intent, returnUrl: '/auth/telegram' });
        expect(facade.restoreIntent()).toBeNull();
        storage.setJson('session', intentKey, { ...intent, returnUrl: destination, expiresAtUtc: '2000-01-01T00:00:00Z' });
        expect(facade.restoreIntent()).toBeNull();
        expect(facade.intent()).toBeNull();
    });
});

async function runWithLockAsync<T>(_name: string, operation: () => Promise<T>): Promise<T> {
    return operation();
}

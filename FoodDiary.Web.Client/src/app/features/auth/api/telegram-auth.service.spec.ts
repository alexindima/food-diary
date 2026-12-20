import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../../environments/environment';
import { telegramLoginTicket, telegramOAuthCode, telegramOAuthState } from '../../../shared/auth/telegram-oidc-values';
import { BrowserStorageService } from '../../../shared/platform/browser-storage.service';
import { TelegramAuthService, TelegramConfigurationRateLimitError } from './telegram-auth.service';

const SESSION_RESPONSE = {
    accessToken: 'fixture-access',
    user: {
        id: 'user-1',
        hasPassword: true,
        isActive: true,
        isEmailConfirmed: true,
        pushNotificationsEnabled: true,
        fastingPushNotificationsEnabled: true,
        socialPushNotificationsEnabled: true,
        fastingCheckInReminderHours: 12,
        fastingCheckInFollowUpReminderHours: 20,
    },
};

describe('Telegram public configuration', () => {
    let service: TelegramAuthService;
    let http: HttpTestingController;
    let stored: unknown;
    let storageAvailable: boolean;
    const base = `${environment.apiUrls.auth}/telegram`;
    beforeEach(() => {
        stored = null;
        storageAvailable = true;
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
        const storage = TestBed.inject(BrowserStorageService);
        vi.spyOn(storage, 'getJson').mockImplementation(() => stored);
        vi.spyOn(storage, 'setJson').mockImplementation((_scope, _key, value) => {
            if (storageAvailable) {
                stored = value;
            }
        });
        service = TestBed.inject(TelegramAuthService);
        http = TestBed.inject(HttpTestingController);
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        http.verify();
    });

    it('shares pending reads and reuses only the public flags for five minutes after a reload', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const flags = { loginEnabled: true, registrationEnabled: false, oidcEnabled: true };
        const first = firstValueFrom(service.configuration());
        const second = firstValueFrom(service.configuration());
        http.expectOne(`${base}/configuration`).flush({ ...flags, extra: 'must-not-be-stored' });
        expect(await Promise.all([first, second])).toEqual([flags, flags]);
        expect(JSON.stringify(stored)).not.toContain('must-not-be-stored');
        const fiveMinutes = 300_000;
        const expiresAt = Date.now() + fiveMinutes;
        vi.setSystemTime(expiresAt - 1);
        const reloaded = TestBed.runInInjectionContext(() => new TelegramAuthService());
        const cached = firstValueFrom(reloaded.configuration());
        http.expectNone(`${base}/configuration`);
        expect(await cached).toEqual(flags);
        vi.setSystemTime(expiresAt);
        const fresh = firstValueFrom(reloaded.configuration());
        http.expectOne(`${base}/configuration`).flush({ ...flags, loginEnabled: false });
        const refreshed = await fresh;
        expect(refreshed.loginEnabled).toBe(false);
    });

    it('discards malformed flags and works in memory when storage is unavailable', async () => {
        storageAvailable = false;
        const flags = { loginEnabled: true, registrationEnabled: false, oidcEnabled: true };
        const invalid = firstValueFrom(service.configuration());
        http.expectOne(`${base}/configuration`).flush({ ...flags, loginEnabled: 'true' });
        await expect(invalid).rejects.toThrow();
        const valid = firstValueFrom(service.configuration());
        http.expectOne(`${base}/configuration`).flush(flags);
        expect(await valid).toEqual(flags);
        const cached = firstValueFrom(service.configuration());
        http.expectNone(`${base}/configuration`);
        expect(await cached).toEqual(flags);
    });

    it('keeps configuration flags and cookie credentials', async () => {
        const pending = firstValueFrom(service.configuration());
        const request = http.expectOne(`${base}/configuration`);
        expect(request.request.withCredentials).toBe(true);
        request.flush({ loginEnabled: false, registrationEnabled: true, oidcEnabled: true });
        const value = await pending;
        expect(value.loginEnabled).toBe(false);
    });
});

describe('Restoring the Telegram configuration after a reload', () => {
    const base = `${environment.apiUrls.auth}/telegram`;
    let http: HttpTestingController;

    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        http.verify();
    });

    function reload(record: unknown): TelegramAuthService {
        const storage = TestBed.inject(BrowserStorageService);
        vi.spyOn(storage, 'getJson').mockReturnValue(record);
        vi.spyOn(storage, 'setJson').mockImplementation(() => {});
        return TestBed.inject(TelegramAuthService);
    }

    it('resumes requests at the stored retry deadline', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const waitMs = 8_000;
        const retryAt = Date.now() + waitMs;
        const reloaded = reload({ retryAt });
        await expect(firstValueFrom(reloaded.configuration())).rejects.toMatchObject({
            name: TelegramConfigurationRateLimitError.name,
            retryAt,
        });
        http.expectNone(`${base}/configuration`);

        vi.setSystemTime(retryAt);
        const flags = { loginEnabled: true, registrationEnabled: false, oidcEnabled: true };
        const fresh = firstValueFrom(reloaded.configuration());
        http.expectOne(`${base}/configuration`).flush(flags);
        expect(await fresh).toEqual(flags);
    });

    it.each([
        { retryAt: 'later' },
        { retryAt: Number.POSITIVE_INFINITY },
        { loginEnabled: true, registrationEnabled: false, oidcEnabled: true },
    ])('refetches instead of trusting malformed session data %j', async record => {
        const reloaded = reload(record);
        const fresh = firstValueFrom(reloaded.configuration());
        const flags = { loginEnabled: false, registrationEnabled: false, oidcEnabled: false };
        http.expectOne(`${base}/configuration`).flush(flags);
        expect(await fresh).toEqual(flags);
    });
});

describe('Telegram generated transport', () => {
    let service: TelegramAuthService;
    let http: HttpTestingController;
    const base = `${environment.apiUrls.auth}/telegram`;
    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
        service = TestBed.inject(TelegramAuthService);
        http = TestBed.inject(HttpTestingController);
    });
    afterEach(() => {
        http.verify();
    });

    it.each([
        { link: false, path: 'start' },
        { link: true, path: 'start-link' },
    ])('starts the $path OIDC flow without a request body', async ({ link, path }) => {
        const pending = firstValueFrom(service.startOidc(link));
        const request = http.expectOne({ method: 'POST', url: `${base}/oidc/${path}` });
        expect(request.request.withCredentials).toBe(true);
        expect(request.request.body).toBeNull();
        request.flush({ authorizationUrl: 'https://example.com/authorize' });
        const value = await pending;
        expect(value.authorizationUrl).toBe('https://example.com/authorize');
    });

    it.each([
        { link: false, path: 'begin', nextAction: 'onboarding' },
        { link: true, path: 'begin-link', nextAction: 'link' },
    ])('retains the intent and passes Mini App data unchanged for $path', async ({ link, path, nextAction }) => {
        const initData = 'fixture-init-data';
        const pending = firstValueFrom(service.beginMiniApp(initData, link));
        const request = http.expectOne({ method: 'POST', url: `${base}/mini-app/${path}` });
        expect(request.request.withCredentials).toBe(true);
        expect(request.request.body).toEqual({ initData });
        request.flush({ ticket: 'ticket', nextAction, expiresAtUtc: '2026-10-07T00:00:00Z' });
        const value = await pending;
        expect(value.nextAction).toBe(nextAction);
    });

    it('keeps the OAuth callback and completion wire values separate and unchanged', async () => {
        const code = telegramOAuthCode('code+special');
        const state = telegramOAuthState('opaque-state');
        const ticket = telegramLoginTicket('abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG');
        const pending = firstValueFrom(service.exchange(code, state));
        const exchange = http.expectOne(`${base}/oidc/exchange`);
        expect(exchange.request.body).toEqual({ code: 'code+special', state: 'opaque-state' });
        expect(exchange.request.withCredentials).toBe(true);
        exchange.flush({ ticket, nextAction: 'link', expiresAtUtc: '2099-01-01T00:00:00Z' });
        const intent = await pending;
        expect(intent.ticket).toBe(ticket);

        service.complete(ticket, 'link').subscribe();
        const completion = http.expectOne(`${base}/complete-link`);
        expect(completion.request.body).toEqual({ ticket });
        expect(completion.request.withCredentials).toBe(true);
        completion.flush(SESSION_RESPONSE);
    });

    it.each(['login', 'register'] as const)('completes %s using the requested language and timezone', async action => {
        const ticket = telegramLoginTicket('abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG');
        const language = 'ru';
        const timeZoneId = 'Asia/Tbilisi';
        const pending = firstValueFrom(service.complete(ticket, action, language, timeZoneId));
        const completion = http.expectOne({ method: 'POST', url: `${base}/complete` });
        expect(completion.request.body).toEqual({ ticket, action, language, timeZoneId });
        expect(completion.request.withCredentials).toBe(true);
        completion.flush(SESSION_RESPONSE);
        const session = await pending;
        expect(session.user.id).toBe(SESSION_RESPONSE.user.id);
    });
});

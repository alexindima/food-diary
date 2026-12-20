import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, type ParamMap } from '@angular/router';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { afterEach, describe, expect, it, type Mock, vi } from 'vitest';

import { environment } from '../../../environments/environment';
import { AuthService } from '../../services/auth.service';
import { LocalizationService } from '../i18n/localization.service';
import { BrowserStorageService } from '../platform/browser-storage.service';
import { BrowserWindowService } from '../platform/browser-window.service';
import { PwaInstallService } from '../service-worker/pwa-install.service';
import { BrowserSessionStateService } from './browser-session-state.service';
import { FacebookAuthorizationService } from './facebook-authorization.service';
import { FacebookCallbackService } from './facebook-callback.service';

const base = `${environment.apiUrls.auth}/facebook`;
const redirect = 'https://www.facebook.com/v23.0/dialog/oauth?state=opaque%2Bstate';
const pendingKey = 'fooddiary.facebook.pending';
const callbackPath = '/auth/facebook/callback';
const query = '?code=one-time&state=opaque%2Bstate';
const session = {
    sessionId: 'session-1',
    roles: ['User'],
    user: {
        id: 'user-1',
        language: 'ru',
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

type Intent = Parameters<FacebookAuthorizationService['start']>[0];
const loginIntent: Intent = { rememberMe: false, returnUrl: '/meals' };
type Fixtures = {
    auth: { getUserId: Mock; acceptExternalAuthentication: Mock };
    localization: { applyLanguagePreferenceAsync: Mock; loadApplicationTranslationsAsync: Mock };
    service: FacebookAuthorizationService;
    storage: BrowserStorageService;
    callback: FacebookCallbackService;
    http: HttpTestingController;
    browser: BrowserWindowService;
    setPreview: (values: string[]) => void;
    navigate: BrowserWindowService['navigateCurrentTab'];
    startAsync: (intent?: Intent, authorizationUrl?: string) => Promise<void>;
    capture: (search?: string) => void;
};

function setup(options: { owner?: string; platform?: string; telegram?: boolean; pwa?: boolean; context?: string } = {}): Fixtures {
    const queryParams = new BehaviorSubject(convertToParamMap({ preview: 'facebook' }));
    function setPreview(values: string[]): void {
        queryParams.next(convertToParamMap(values.length === 0 ? {} : { preview: values }));
    }
    const route = {
        queryParamMap: queryParams.asObservable(),
        get snapshot(): { queryParamMap: ParamMap } {
            return { queryParamMap: queryParams.value };
        },
    };
    const auth = {
        getUserId: vi.fn<() => string | null>().mockReturnValue(options.owner ?? null),
        acceptExternalAuthentication: vi.fn(),
    };
    const localization = {
        applyLanguagePreferenceAsync: vi.fn().mockResolvedValue(undefined),
        loadApplicationTranslationsAsync: vi.fn().mockResolvedValue(undefined),
    };
    TestBed.configureTestingModule({
        providers: [
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: ActivatedRoute, useValue: route },
            { provide: PLATFORM_ID, useValue: options.platform ?? 'browser' },
            { provide: AuthService, useValue: auth },
            { provide: LocalizationService, useValue: localization },
            {
                provide: BrowserSessionStateService,
                useValue: { telegram: options.telegram === true, contextId: vi.fn().mockReturnValue(options.context ?? null) },
            },
            { provide: PwaInstallService, useValue: { shouldRememberSession: vi.fn().mockReturnValue(options.pwa === true) } },
        ],
    });
    const browser = TestBed.inject(BrowserWindowService);
    const http = TestBed.inject(HttpTestingController);
    const navigate = vi.spyOn(browser, 'navigateCurrentTab').mockImplementation(() => {});
    const callback = TestBed.inject(FacebookCallbackService);
    const service = TestBed.inject(FacebookAuthorizationService);
    const storage = TestBed.inject(BrowserStorageService);
    function capture(search = query): void {
        setPreview([]);
        browser.replaceCurrentUrl(`${callbackPath}${search}#_=_`);
        callback.capture();
    }
    async function startAsync(intent: Intent = loginIntent, authorizationUrl = redirect): Promise<void> {
        const started = firstValueFrom(service.start(intent));
        const request = http.expectOne({ method: 'POST', url: `${base}/start` });
        expect(request.request.body).toEqual({ link: intent === 'link' });
        request.flush({ authorizationUrl });
        return started;
    }
    return { service, auth, http, browser, storage, callback, navigate, localization, capture, startAsync, setPreview };
}

afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.inject(BrowserStorageService).removeItem('session', pendingKey);
    window.history.replaceState({}, '', '/');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('Facebook browser availability', () => {
    it.each([[], [''], ['other'], ['Facebook'], ['facebook', 'facebook'], ['other', 'facebook']].map(values => ({ values })))(
        'requires a single exact preview parameter for login and linking: %o',
        async ({ values }) => {
            const { service, http, setPreview, auth } = setup();
            setPreview(values);
            expect(await firstValueFrom(service.enabled())).toBe(false);
            expect(await firstValueFrom(service.status())).toBeNull();
            await expect(firstValueFrom(service.start(loginIntent))).rejects.toThrow();
            auth.getUserId.mockReturnValue('user-1');
            await expect(firstValueFrom(service.start('link'))).rejects.toThrow();
            http.expectNone(request => request.url.startsWith(base));
        },
    );

    it('withdraws preview on a query-only navigation and cancels the previous availability request', () => {
        const { service, http, setPreview } = setup();
        const values: boolean[] = [];
        const subscription = service.enabled().subscribe(enabled => values.push(enabled));
        const first = http.expectOne(`${base}/configuration`);
        setPreview([]);
        expect(first.cancelled).toBe(true);
        setPreview(['facebook']);
        http.expectOne(`${base}/configuration`).flush({ enabled: true });
        setPreview([]);
        expect(values).toEqual([false, true, false]);
        subscription.unsubscribe();
    });

    it('does not expose web authentication inside a native shell', async () => {
        vi.stubGlobal('Capacitor', { isNativePlatform: vi.fn().mockReturnValue(true) });
        const { service } = setup();
        expect(await firstValueFrom(service.enabled())).toBe(false);
        expect(await firstValueFrom(service.status())).toBeNull();
    });

    it('enables the provider only when explicitly configured and reads the signed-in status', async () => {
        const { service, http } = setup();
        const enabled = firstValueFrom(service.enabled());
        http.expectOne({ method: 'GET', url: `${base}/configuration` }).flush({ enabled: true });
        expect(await enabled).toBe(true);
        for (const linked of [true, false]) {
            const result = firstValueFrom(service.status());
            http.expectOne({ method: 'GET', url: `${base}/status` }).flush({ enabled: true, linked });
            expect(await result).toBe(linked);
        }
    });

    it.each([{ enabled: false }, { enabled: true, linked: 'false' }])('ignores disabled and malformed status %o', async body => {
        const { service, http } = setup();
        const result = firstValueFrom(service.status());
        http.expectOne(`${base}/status`).flush(body);
        expect(await result).toBeNull();
    });

    it('hides both entry points when requests fail', async () => {
        const { service, http } = setup();
        const enabled = firstValueFrom(service.enabled());
        const status = firstValueFrom(service.status());
        http.expectOne(`${base}/configuration`).error(new ProgressEvent('offline'));
        http.expectOne(`${base}/status`).error(new ProgressEvent('offline'));
        expect(await enabled).toBe(false);
        expect(await status).toBeNull();
    });

    it.each([{ platform: 'server' }, { context: 'impersonation' }, { telegram: true }])('does not start under %o', async options => {
        const { service, http } = setup(options);
        expect(await firstValueFrom(service.enabled())).toBe(false);
        expect(await firstValueFrom(service.status())).toBeNull();
        await expect(firstValueFrom(service.start('link'))).rejects.toThrow();
        http.expectNone(request => request.url.startsWith(base));
    });
});

describe('Facebook authorization redirect', () => {
    it.each([
        'http://www.facebook.com/?state=test',
        'https://www.facebook.com.example.org/?state=test',
        'blob:https://www.facebook.com/?state=test',
        'https://user@www.facebook.com/?state=test',
        'https://:pass@www.facebook.com/?state=test',
        'https://www.facebook.com/',
        'https://www.facebook.com/?state=one&state=two',
        'https://www.facebook.com/?state=%20',
    ])('rejects an unsafe authorization target %s', async url => {
        const { navigate, startAsync } = setup();
        await expect(startAsync(undefined, url)).rejects.toThrow();
        expect(navigate).not.toHaveBeenCalled();
    });

    it('does not redirect when storage is unavailable', async () => {
        const { storage, navigate, startAsync } = setup();
        vi.spyOn(storage, 'setJson').mockImplementation(() => {});
        await expect(startAsync()).rejects.toThrow();
        expect(navigate).not.toHaveBeenCalled();
    });

    it('does not redirect when the owner changes during the start request', async () => {
        const { auth, navigate, startAsync } = setup({ owner: 'owner' });
        auth.getUserId.mockReturnValueOnce('owner').mockReturnValueOnce('changed');
        await expect(startAsync('link')).rejects.toThrow();
        expect(navigate).not.toHaveBeenCalled();
    });

    it('ignores a start response after the user leaves preview', async () => {
        const { service, http, navigate, storage, setPreview } = setup();
        const started = firstValueFrom(service.start(loginIntent));
        const request = http.expectOne(`${base}/start`);
        setPreview([]);
        request.flush({ authorizationUrl: redirect });
        await expect(started).rejects.toThrow();
        expect(navigate).not.toHaveBeenCalled();
        expect(storage.getItem('session', pendingKey)).toBeNull();
    });

    it('requires authentication before linking', async () => {
        const { service } = setup();
        await expect(firstValueFrom(service.start('link'))).rejects.toThrow();
    });
});

describe('Facebook callback processing', () => {
    it.each([
        { returnUrl: '/products', pwa: false, rememberMe: true, destination: '/products' },
        { returnUrl: null, pwa: true, rememberMe: false, destination: null },
        { returnUrl: '//untrusted', pwa: false, rememberMe: false, destination: null },
        { returnUrl: '/\\untrusted', pwa: false, rememberMe: false, destination: null },
    ])('applies the cookie session, language and internal destination for %o', async ({ returnUrl, pwa, rememberMe, destination }) => {
        const { startAsync, storage, navigate, capture, browser, service, http, auth, localization } = setup({ pwa });
        await startAsync({ rememberMe, returnUrl });
        expect(navigate).toHaveBeenCalledWith(redirect);
        capture();
        expect(browser.getHref()).toBe(`${window.location.origin}${callbackPath}`);
        expect(storage.getItem('session', pendingKey)).not.toContain('one-time');
        const outcome = service.completeAsync();
        expect(storage.getItem('session', pendingKey)).toBeNull();
        const request = http.expectOne({ method: 'POST', url: base });
        expect(request.request.body).toEqual({ code: 'one-time', state: 'opaque+state', rememberMe: pwa || rememberMe });
        request.flush(session);
        expect(await outcome).toEqual({ kind: 'login', returnUrl: destination });
        expect(auth.acceptExternalAuthentication).toHaveBeenCalledWith(
            expect.objectContaining({ sessionId: session.sessionId }),
            pwa || rememberMe,
            expect.any(Number),
        );
        expect(localization.applyLanguagePreferenceAsync).toHaveBeenCalledWith('ru');
        expect(localization.loadApplicationTranslationsAsync).toHaveBeenCalledOnce();
        capture();
        expect(await service.completeAsync()).toEqual({ kind: 'invalid' });
    });

    it.each(['user-1', 'wrong-user'])('checks that the link result belongs to the original account (%s)', async id => {
        const { startAsync, service, http, capture, auth } = setup({ owner: 'user-1' });
        await startAsync('link');
        capture();
        const outcome = service.completeAsync();
        const request = http.expectOne({ method: 'POST', url: `${base}/link` });
        expect(request.request.body).toEqual({ code: 'one-time', state: 'opaque+state' });
        request.flush({ id });
        expect(await outcome).toEqual({ kind: id === 'user-1' ? 'linked' : 'invalid' });
        expect(auth.acceptExternalAuthentication).not.toHaveBeenCalled();
    });

    it('rejects the link when another account is active at callback', async () => {
        const { startAsync, service, capture, auth } = setup({ owner: 'user-1' });
        await startAsync('link');
        auth.getUserId.mockReturnValue('other');
        capture();
        expect(await service.completeAsync()).toEqual({ kind: 'invalid' });
    });
});

describe('unusable Facebook callbacks', () => {
    it.each([
        ['?state=wrong&code=valid', 'invalid'],
        ['?state=wrong&error=temporarily_unavailable', 'invalid'],
        ['?state=opaque%2Bstate&error=temporarily_unavailable', 'failed'],
        ['?state=opaque%2Bstate', 'invalid'],
        [`${query}&code=other`, 'invalid'],
        [`${query}&error=provider_failure`, 'invalid'],
        [`${query}&error=access_denied`, 'cancelled'],
    ])('consumes and rejects %s without any exchange', async (search, kind) => {
        const { startAsync, service, storage, capture } = setup();
        await startAsync();
        capture(search);
        expect(await service.completeAsync()).toEqual({ kind });
        expect(storage.getItem('session', pendingKey)).toBeNull();
    });

    it('refuses to send the code if pending state cannot be cleared', async () => {
        const { service, startAsync, storage, capture } = setup();
        await startAsync();
        capture();
        vi.spyOn(storage, 'removeItem').mockImplementationOnce(() => {});
        expect(await service.completeAsync()).toEqual({ kind: 'invalid' });
    });

    it('keeps other pages intact and exposes the in-memory callback only once', () => {
        const { callback, browser } = setup();
        browser.replaceCurrentUrl('/profile?code=keep');
        callback.capture();
        expect(browser.getSearch()).toBe('?code=keep');
        expect(callback.take()).toBeNull();
        browser.replaceCurrentUrl(`${callbackPath}/${query}`);
        callback.capture();
        expect(callback.take()?.get('code')).toBe('one-time');
        expect(callback.take()).toBeNull();
    });

    it('falls back to a clean URL and never exchanges a code when history access fails', async () => {
        const { callback, browser, service, navigate } = setup();
        browser.replaceCurrentUrl(`${callbackPath}${query}`);
        vi.spyOn(browser, 'replaceCurrentUrl').mockImplementation(() => {
            throw new Error('History access denied');
        });
        callback.capture();
        expect(navigate).toHaveBeenCalledWith(callbackPath);
        expect(await service.completeAsync()).toEqual({ kind: 'invalid' });
        window.history.replaceState({}, '', callbackPath);
        callback.capture();
        expect(navigate).toHaveBeenCalledOnce();
    });

    it('rejects an empty response without querying the API', async () => {
        const { browser, callback, service } = setup();
        browser.replaceCurrentUrl(callbackPath);
        vi.spyOn(browser, 'getSearch').mockReturnValue(null);
        callback.capture();
        expect(await service.completeAsync()).toEqual({ kind: 'invalid' });
    });
});

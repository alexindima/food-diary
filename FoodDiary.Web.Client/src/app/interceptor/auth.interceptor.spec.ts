import { HttpClient, HttpContext, HttpStatusCode, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../environments/environment';
import { waitForAsyncTasksAsync } from '../../testing/async-testing';
import { SKIP_AUTH } from '../constants/http-context.tokens';
import { MealService } from '../features/meals/api/meal.service';
import { AuthService } from '../services/auth.service';
import type { MealHttpResponsePagedHttpResponse } from '../shared/api/sdk/generated/model/meal-http-response-paged-http-response';
import type { UserPrivacyState } from '../shared/api/user.service';
import { BrowserSessionStateService } from '../shared/auth/browser-session-state.service';
import { SessionEventsService } from '../shared/auth/session-events.service';
import { PrivacyConsentFacade } from '../shared/privacy/privacy-consent.facade';
import { PRIVACY_NOTICE_VERSION } from '../shared/privacy/privacy-notice-version';
import { authInterceptor } from './auth.interceptor';

const root = environment.apiUrls.auth.replace(/\/auth$/, '');
const privacy = {
    state: signal<UserPrivacyState | null>(null),
    ensureHealthConsentAsync: vi.fn<(forceReview: boolean) => Promise<boolean>>(),
};
let http: HttpClient;
let requests: HttpTestingController;
let auth: {
    getToken: ReturnType<typeof vi.fn>;
    refreshSession: ReturnType<typeof vi.fn>;
    getUserId: ReturnType<typeof vi.fn>;
    isImpersonating: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
    privacy.state.set(null);
    privacy.ensureHealthConsentAsync.mockReset();
    auth = {
        getToken: vi.fn(() => null),
        refreshSession: vi.fn(() => of(true)),
        getUserId: vi.fn(() => 'user-a'),
        isImpersonating: vi.fn(() => false),
    };
    TestBed.configureTestingModule({
        providers: [
            provideHttpClient(withInterceptors([authInterceptor])),
            provideHttpClientTesting(),
            { provide: AuthService, useValue: auth },
            { provide: PrivacyConsentFacade, useValue: privacy },
        ],
    });
    http = TestBed.inject(HttpClient);
    requests = TestBed.inject(HttpTestingController);
});
afterEach(() => {
    requests.verify();
});

describe('Telegram unlink confirmation', () => {
    it.each(['/auth/telegram/unlink/oidc/complete', '/auth/telegram/disconnect', '/auth/telegram/disconnect/confirm'])(
        'does not refresh or replay a rejected account disconnect %s',
        pathSuffix => {
            const path = `${root}${pathSuffix}`;
            const failed = vi.fn();
            const rejection = { error: 'Authentication.TelegramInvalidProof' };
            const status = { status: HttpStatusCode.Unauthorized, statusText: 'Unauthorized' };
            http.post(path, { code: 'code', state: 'attempt' }).subscribe({ error: failed });
            requests.expectOne(path).flush(rejection, status);
            const repeated = requests.match(path);
            for (const request of repeated) {
                request.flush(rejection, status);
            }
            expect(auth.refreshSession, 'Unlink confirmation must not restart the current session').not.toHaveBeenCalled();
            expect(repeated).toHaveLength(0);
            expect(failed).toHaveBeenCalledOnce();
        },
    );
});

it('keeps browser transport on anonymous API requests without applying or refreshing the account token', () => {
    auth.getToken.mockReturnValue('fixture-token');
    const url = `${root}/logs`;
    const failed = vi.fn();
    http.post(url, {}, { context: new HttpContext().set(SKIP_AUTH, true) }).subscribe({ error: failed });
    const request = requests.expectOne(url);
    expect(request.request.headers.has('Authorization')).toBe(false);
    expect(request.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
    expect(request.request.withCredentials).toBe(true);
    request.flush({}, { status: HttpStatusCode.Unauthorized, statusText: 'Unauthorized' });
    expect(failed).toHaveBeenCalledOnce();
    expect(auth.refreshSession).not.toHaveBeenCalled();
    requests.expectNone(url);
});

describe('Facebook session request protection', () => {
    it.each([
        ['', null],
        ['/link', 'session-a'],
        ['/start', 'session-a'],
    ] as const)('protects %s without replaying the code', (suffix, expected) => {
        TestBed.inject(BrowserSessionStateService).sessionId.set('session-a');
        const url = `${root}/auth/facebook${suffix}`;
        const failed = vi.fn();
        http.post(url, {}).subscribe({ error: failed });
        const request = requests.expectOne(url);
        expect(request.request.headers.get('X-FoodDiary-Session')).toBe(expected);
        expect(request.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
        expect(request.request.withCredentials).toBe(true);
        request.flush({}, { status: HttpStatusCode.Unauthorized, statusText: 'Unauthorized' });
        expect(auth.refreshSession).not.toHaveBeenCalled();
        expect(failed).toHaveBeenCalledOnce();
        requests.expectNone(url);
    });
});

describe('browser session request protection', () => {
    it('uses browser credentials and the CSRF header without adding a bearer token', () => {
        http.post(`${root}/meals`, {}).subscribe();
        const request = requests.expectOne(`${root}/meals`);
        expect(request.request.withCredentials).toBe(true);
        expect(request.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
        expect(request.request.headers.get('X-FoodDiary-Client')).toBe('web');
        expect(request.request.headers.has('Authorization')).toBe(false);
        request.flush({});
    });

    it('binds a mutation and logout to the expected session identity', () => {
        TestBed.inject(BrowserSessionStateService).sessionId.set('session-a');
        for (const path of ['/meals', '/auth/logout']) {
            http.post(root + path, {}).subscribe();
            const request = requests.expectOne(root + path);
            expect(request.request.headers.get('X-FoodDiary-Session')).toBe('session-a');
            request.flush({});
        }
    });

    it('does not pin login or session restoration to a previous identity', () => {
        TestBed.inject(BrowserSessionStateService).sessionId.set('old-session');
        http.post(`${root}/auth/session`, {}).subscribe();
        const request = requests.expectOne(`${root}/auth/session`);
        expect(request.request.headers.has('X-FoodDiary-Session')).toBe(false);
        request.flush({});
    });

    it('adds an explicit impersonation context without exposing its secret', () => {
        TestBed.inject(BrowserSessionStateService).contextId.set('context-a');
        http.get(`${root}/users/info`).subscribe();
        const request = requests.expectOne(`${root}/users/info`);
        expect(request.request.headers.get('X-FoodDiary-Context')).toBe('context-a');
        expect(request.request.headers.has('Authorization')).toBe(false);
        request.flush({});
    });

    it('never sends authentication metadata or credentials to external storage', () => {
        auth.getToken.mockReturnValue('telegram-access');
        http.put('https://storage.example/upload', {}, { context: new HttpContext().set(SKIP_AUTH, true) }).subscribe();
        const request = requests.expectOne('https://storage.example/upload');
        expect(request.request.withCredentials).toBe(false);
        expect(request.request.headers.keys()).toEqual([]);
        request.flush({});
    });

    it('retains the explicit token transport used by Telegram', () => {
        auth.getToken.mockReturnValue('telegram-access');
        http.get(`${root}/meals`).subscribe();
        const request = requests.expectOne(`${root}/meals`);
        expect(request.request.headers.get('Authorization')).toBe('Bearer telegram-access');
        request.flush({});
    });
});

describe('browser session revalidation', () => {
    it('updates role metadata after a policy denial without replaying the operation', () => {
        const failed = vi.fn();
        http.post(`${root}/products`, {}).subscribe({ error: failed });
        requests.expectOne(`${root}/products`).flush({ error: 'Authentication.Forbidden' }, { status: 403, statusText: 'Forbidden' });
        expect(auth.refreshSession).toHaveBeenCalledOnce();
        requests.expectNone(`${root}/products`);
        expect(failed).toHaveBeenCalledOnce();
    });

    it('revalidates a session on 401 and preserves the original mutation', () => {
        const completed = vi.fn();
        http.put(`${root}/meals/one`, { value: 3 }).subscribe(completed);
        requests.expectOne(`${root}/meals/one`).flush({}, { status: HttpStatusCode.Unauthorized, statusText: 'Unauthorized' });
        const retried = requests.expectOne(`${root}/meals/one`);
        expect(auth.refreshSession).toHaveBeenCalledOnce();
        expect(retried.request.body).toEqual({ value: 3 });
        expect(retried.request.headers.has('Authorization')).toBe(false);
        retried.flush({});
        expect(completed).toHaveBeenCalledOnce();
    });

    it('does not retry when session revalidation fails', () => {
        auth.refreshSession.mockReturnValue(of(false));
        const failed = vi.fn();
        http.put(`${root}/meals/one`, {}).subscribe({ error: failed });
        requests.expectOne(`${root}/meals/one`).flush({}, { status: HttpStatusCode.Unauthorized, statusText: 'Unauthorized' });
        requests.expectNone(`${root}/meals/one`);
        expect(failed).toHaveBeenCalledOnce();
    });

    it('does not reinterpret an incorrect current password as an expired session', () => {
        const failed = vi.fn();
        http.post(`${root}/users/password`, {}).subscribe({ error: failed });
        requests
            .expectOne(`${root}/users/password`)
            .flush({ error: 'User.InvalidPassword' }, { status: HttpStatusCode.Unauthorized, statusText: 'Unauthorized' });
        expect(auth.refreshSession).not.toHaveBeenCalled();
        expect(failed).toHaveBeenCalledOnce();
    });

    it('does not recursively retry login or session restoration', () => {
        for (const path of [
            '/auth/login',
            '/auth/email-code/request',
            '/auth/email-code/login',
            '/auth/session',
            '/auth/passkeys/login/verify',
            '/auth/passkeys/register/verify',
            '/auth/LOGIN?returnUrl=/meals?date=today',
        ]) {
            http.post(root + path, {}).subscribe({ error: () => {} });
            requests.expectOne(root + path).flush({}, { status: HttpStatusCode.Unauthorized, statusText: 'Unauthorized' });
        }
        expect(auth.refreshSession).not.toHaveBeenCalled();
    });

    it.each(['/auth/telegram/mini-app/begin', '/auth/telegram/mini-app/begin-link'])(
        'does not refresh a session when fresh Telegram proof is rejected at %s',
        path => {
            auth.refreshSession.mockReturnValue(of(false));
            const failed = vi.fn();
            http.post(root + path, { initData: 'invalid-proof' }).subscribe({ error: failed });
            requests
                .expectOne(root + path)
                .flush({ error: 'Telegram.InvalidProof' }, { status: HttpStatusCode.Unauthorized, statusText: 'Unauthorized' });
            expect(auth.refreshSession).not.toHaveBeenCalled();
            expect(failed).toHaveBeenCalledOnce();
        },
    );
});

describe('health consent recovery', () => {
    it.each([true, false])('only replays the rejected action after consent, granted=%s', async granted => {
        const path = `${root}/hydration`;
        const body = { amount: 250 };
        const rejection = { error: 'Privacy.HealthConsentRequired' };
        const forbidden = { status: HttpStatusCode.Forbidden, statusText: 'Forbidden' };
        let completeReview: (allowed: boolean) => void = () => {};
        privacy.ensureHealthConsentAsync.mockReturnValue(new Promise(resolve => (completeReview = resolve)));
        const failed = vi.fn();
        http.post(path, body).subscribe({ error: failed });

        requests.expectOne(path).flush(rejection, forbidden);
        requests.expectNone(path);
        expect(privacy.ensureHealthConsentAsync).toHaveBeenCalledOnce();

        completeReview(granted);
        await waitForAsyncTasksAsync();

        if (granted) {
            const retry = requests.expectOne(path);
            expect(retry.request.body).toEqual(body);
            retry.flush(rejection, forbidden);
        }
        requests.expectNone(path);
        expect(privacy.ensureHealthConsentAsync).toHaveBeenCalledOnce();
        expect(failed).toHaveBeenCalledOnce();
    });
});

describe('health consent recovery for diary reads', () => {
    it.each([
        { title: 'replays the generated diary GET after initial consent', previouslyAccepted: false, granted: true },
        { title: 'keeps the diary GET rejected when revoked consent is declined again', previouslyAccepted: true, granted: false },
    ])('$title', async ({ previouslyAccepted, granted }) => {
        if (previouslyAccepted) {
            privacy.state.set({
                noticeVersion: PRIVACY_NOTICE_VERSION,
                healthAcceptedAtUtc: '2026-11-20T00:00:00Z',
                healthDeclinedAtUtc: null,
                aiAcceptedAtUtc: null,
                marketingAcceptedAtUtc: null,
            });
        }
        let completeReview = (_allowed: boolean): void => {};
        privacy.ensureHealthConsentAsync.mockReturnValue(
            new Promise(resolve => {
                completeReview = resolve;
            }),
        );
        const path = environment.apiUrls.meals;
        const rejection = { error: 'Privacy.HealthConsentRequired' };
        const forbidden = { status: HttpStatusCode.Forbidden, statusText: 'Forbidden' };
        const pageNumber = 1;
        const pageLimit = 10;
        const meals = TestBed.inject(MealService);
        const outcome = Promise.allSettled([
            firstValueFrom(meals.query(pageNumber, pageLimit, { dateFrom: '2026-11-01', dateTo: '2026-11-21' })),
        ]);
        const read = requests.expectOne(request => request.method === 'GET' && request.url === path);
        expect(read.request.params.get('dateFrom')).toBe('2026-11-01');
        expect(read.request.params.get('dateTo')).toBe('2026-11-21');
        read.flush(rejection, forbidden);
        expect(privacy.ensureHealthConsentAsync).toHaveBeenCalledExactlyOnceWith(previouslyAccepted);
        requests.expectNone(request => request.url === path);

        completeReview(granted);
        await waitForAsyncTasksAsync();
        if (granted) {
            const page = {
                data: [],
                page: pageNumber,
                limit: pageLimit,
                totalPages: 0,
                totalItems: 0,
            } satisfies MealHttpResponsePagedHttpResponse;
            requests.expectOne({ method: 'GET', url: read.request.urlWithParams }).flush(page);
            expect(await outcome).toEqual([{ status: 'fulfilled', value: page }]);
        } else {
            expect(await outcome).toMatchObject([{ status: 'rejected', reason: { status: forbidden.status, error: rejection } }]);
        }
        requests.expectNone(request => request.url === path);
        expect(privacy.ensureHealthConsentAsync).toHaveBeenCalledOnce();
        expect(auth.refreshSession).not.toHaveBeenCalled();
    });
});

describe('Authentication for binary exports', () => {
    const unauthorized = { status: HttpStatusCode.Unauthorized, statusText: 'Unauthorized' };

    it('preserves the sensitive export password error without refreshing or resending the request', async () => {
        const path = `${environment.apiUrls.export}/cycle/sensitive`;
        const error = new Blob([JSON.stringify({ error: 'User.InvalidPassword' })], { type: 'application/json' });
        const exportRequest = firstValueFrom(
            http.post(path, { dateFrom: '2026-05-01', dateTo: '2026-05-14', currentPassword: 'test-password' }, { responseType: 'blob' }),
        );
        const rejected = expect(exportRequest).rejects.toMatchObject({ status: HttpStatusCode.Unauthorized, error });

        requests.expectOne({ method: 'POST', url: path }).flush(error, unauthorized);

        await rejected;
        expect(auth.refreshSession).not.toHaveBeenCalled();
        requests.expectNone(path);
    });

    it('recovers an unreadable 401 response and retries the download with the refreshed access token', async () => {
        const path = `${environment.apiUrls.export}/personal-data`;
        auth.getToken.mockReturnValue('expired-test-access');
        auth.refreshSession.mockImplementation(() => {
            auth.getToken.mockReturnValue('refreshed-test-access');
            return of(true);
        });
        const download = firstValueFrom(http.get(path, { responseType: 'blob', headers: { Accept: 'application/zip' } }));
        const original = requests.expectOne({ method: 'GET', url: path });
        expect(original.request.headers.get('Authorization')).toBe('Bearer expired-test-access');

        original.flush(new Blob(['Authentication needed'], { type: 'text/plain' }), unauthorized);
        await vi.waitFor(() => {
            expect(auth.refreshSession).toHaveBeenCalledOnce();
        });

        const retry = requests.expectOne({ method: 'GET', url: path });
        expect(retry.request.headers.get('Authorization')).toBe('Bearer refreshed-test-access');
        expect(retry.request.headers.get('Accept')).toBe('application/zip');
        expect(retry.request.responseType).toBe('blob');
        const archive = new Blob(['archive'], { type: 'application/zip' });
        retry.flush(archive);
        expect(await download).toBe(archive);
    });

    it('does not refresh or replay a previous account download when the Blob starts decoding before a switch', async () => {
        const path = `${environment.apiUrls.export}/personal-data`;
        const error = new Blob([JSON.stringify({ error: 'Authentication.Unauthorized' })], { type: 'application/json' });
        const download = firstValueFrom(http.get(path, { responseType: 'blob' }));
        const rejected = expect(download).rejects.toMatchObject({ status: HttpStatusCode.Unauthorized, error });

        requests.expectOne({ method: 'GET', url: path }).flush(error, unauthorized);
        auth.getUserId.mockReturnValue('user-b');
        TestBed.inject(SessionEventsService).notifyAuthenticated();

        await rejected;
        expect(auth.refreshSession).not.toHaveBeenCalled();
        requests.expectNone(path);
    });
});

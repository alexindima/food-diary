import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { environment } from '../../../environments/environment';
import { SKIP_AUTH } from '../../constants/http-context.tokens';
import { SKIP_OBSERVABILITY } from '../../constants/observability-context.tokens';
import { ClientTelemetrySessionService } from '../observability/client-telemetry-session.service';
import { BrowserStorageService } from '../platform/browser-storage.service';
import { BrowserWindowService } from '../platform/browser-window.service';
import { MarketingAttributionService } from './marketing-attribution.service';
import { MARKETING_ATTRIBUTION_ENABLED } from './marketing-attribution-enabled';
import { MARKETING_NOTICE_VERSION, MarketingConsentService } from './marketing-consent.service';

const MAXIMUM_CONSENT_AGE_MS = 15_552_000_000;

describe('MarketingAttributionService', () => {
    it('clears old campaign data and skips landing and signup even after prior consent when disabled', () => {
        const { service, httpMock, storage } = setup({}, true, false);
        storage.setItem('local', 'fd_marketing_anonymous_id', 'legacy-id');
        storage.setJson('local', 'fd_marketing_first_touch', { utmCampaign: 'old-campaign' });
        storage.setItem('session', 'fd_marketing_session_capture', 'legacy-capture');

        service.initialize();
        TestBed.inject(MarketingConsentService).decide(true);
        service.recordSignupCompleted();

        httpMock.expectNone(() => true);
        expect(storage.getItem('local', 'fd_marketing_anonymous_id')).toBeNull();
        expect(storage.getJson('local', 'fd_marketing_first_touch')).toBeNull();
        expect(storage.getItem('session', 'fd_marketing_session_capture')).toBeNull();
    });

    it('starts only after an explicit opt-in and stops after withdrawal', () => {
        const { service, httpMock, storage } = setup({}, false);
        service.initialize();
        httpMock.expectNone(() => true);
        const consent = TestBed.inject(MarketingConsentService);
        consent.decide(true);
        const request = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events`);
        expect(request.request.body).toMatchObject({
            consentNoticeVersion: MARKETING_NOTICE_VERSION,
            consentGrantedAtUtc: consent.grantedAt(),
        });
        request.flush(null);
        consent.decide(false);
        service.recordSignupCompleted();
        expect(storage.getItem('local', 'fd_marketing_anonymous_id')).toBeNull();
        httpMock.expectNone(() => true);
        httpMock.verify();
    });
    it('does not capture a visitor or signup before marketing opt-in and removes legacy identifiers', () => {
        const { service, httpMock, storage } = setup({}, false);
        storage.setItem('local', 'fd_marketing_anonymous_id', 'legacy-id');
        service.initialize();
        service.recordSignupCompleted();
        httpMock.expectNone(() => true);
        expect(storage.getItem('local', 'fd_marketing_anonymous_id')).toBeNull();
        expect(storage.getJson('local', 'fd_marketing_first_touch')).toBeNull();
        expect(storage.getItem('session', 'fd_marketing_session_capture')).toBeNull();
        httpMock.verify();
    });
});

describe('Marketing attribution recovery with stored consent', () => {
    it('keeps withdrawal effective when pending landing and signup submissions both fail', () => {
        const { service, httpMock, storage } = setup();
        const consent = TestBed.inject(MarketingConsentService);
        service.initialize();
        const landing = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events`);
        service.recordSignupCompleted();
        const signup = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events/signup`);
        expect(landing.request.body).toMatchObject({ consentGrantedAtUtc: consent.grantedAt() });
        expect(signup.request.body).toMatchObject({ consentGrantedAtUtc: consent.grantedAt() });

        consent.decide(false);
        landing.flush('Unavailable', { status: HttpStatusCode.ServiceUnavailable, statusText: 'Unavailable' });
        signup.flush('Unavailable', { status: HttpStatusCode.ServiceUnavailable, statusText: 'Unavailable' });
        service.initialize();
        service.recordSignupCompleted();

        expect(consent.currentDecision()?.allowed).toBe(false);
        expect(storage.getItem('local', 'fd_marketing_anonymous_id')).toBeNull();
        expect(storage.getJson('local', 'fd_marketing_first_touch')).toBeNull();
        expect(storage.getItem('session', 'fd_marketing_session_capture')).toBeNull();
        httpMock.expectNone(() => true);
        httpMock.verify();
    });

    it.each(['initialize', 'recordSignupCompleted'] as const)('skips %s if the saved consent expires during startup', action => {
        vi.useFakeTimers();
        try {
            const { service, httpMock, storage, browserWindow } = setup();
            const now = Date.now();
            storage.setJson('local', 'fd_marketing_consent', {
                version: MARKETING_NOTICE_VERSION,
                allowed: true,
                decidedAt: new Date(now - MAXIMUM_CONSENT_AGE_MS + 1).toISOString(),
            });
            const consent = TestBed.inject(MarketingConsentService);
            expect(consent.isAllowed()).toBe(true);
            vi.spyOn(browserWindow, 'isAvailable').mockImplementationOnce(() => {
                vi.setSystemTime(now + 1);
                return true;
            });

            service[action]();

            expect(consent.isAllowed()).toBe(false);
            expect(storage.getItem('local', 'fd_marketing_anonymous_id')).toBeNull();
            expect(storage.getJson('local', 'fd_marketing_first_touch')).toBeNull();
            httpMock.expectNone(() => true);
            httpMock.verify();
        } finally {
            vi.useRealTimers();
        }
    });
});

it('does not submit signup attribution when consent expires while reading its saved campaign', () => {
    vi.useFakeTimers();
    try {
        const { service, httpMock, storage } = setup();
        const now = Date.now();
        const consent = TestBed.inject(MarketingConsentService);
        storage.setJson('local', 'fd_marketing_consent', {
            version: MARKETING_NOTICE_VERSION,
            allowed: true,
            decidedAt: new Date(now - MAXIMUM_CONSENT_AGE_MS + 1).toISOString(),
        });
        const firstTouchKey = 'fd_marketing_first_touch';
        storage.setJson('local', firstTouchKey, {
            anonymousId: 'saved-visitor',
            sessionId: 'saved-session',
            landingPath: '/food-diary?utm_source=campaign',
        });
        expect(consent.isAllowed()).toBe(true);
        const readJson = storage.getJson.bind(storage);
        let readForSanitization = false;
        vi.spyOn(storage, 'getJson').mockImplementation((scope, key) => {
            const value = readJson(scope, key);
            if (scope === 'local' && key === firstTouchKey) {
                if (readForSanitization) {
                    vi.setSystemTime(now + 1);
                }
                readForSanitization = true;
            }
            return value;
        });

        service.recordSignupCompleted();

        expect(consent.grantedAt()).toBeNull();
        httpMock.expectNone(`${environment.apiUrls.marketing}/attribution-events/signup`);
        httpMock.verify();
    } finally {
        vi.useRealTimers();
    }
});
describe('MarketingAttributionService capture', () => {
    it('captures UTM landing attribution once per session', () => {
        const { service, httpMock, storage } = setup();

        service.initialize();

        const req = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events`);
        expect(req.request.method).toBe('POST');
        expect(req.request.context.get(SKIP_AUTH)).toBe(true);
        expect(req.request.context.get(SKIP_OBSERVABILITY)).toBe(true);
        expect(req.request.withCredentials).toBe(false);
        expect(req.request.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/u);
        expect(req.request.body).toMatchObject({
            sessionId: 'fd-session-test',
            landingPath: '/food-diary?utm_source=telegram&utm_medium=social&utm_campaign=launch',
            referrerHost: 't.me',
            utmSource: 'telegram',
            utmMedium: 'social',
            utmCampaign: 'launch',
            buildVersion: environment.buildVersion,
        });
        expect(req.request.body).not.toHaveProperty('eventType');
        expect(req.request.body).not.toHaveProperty('userId');
        expect(JSON.stringify(req.request.body)).toContain('fd-anon-');
        req.flush(null);

        service.initialize();
        httpMock.expectNone(`${environment.apiUrls.marketing}/attribution-events`);
        expect(storage.getJson('local', 'fd_marketing_first_touch')).not.toBeNull();
        httpMock.verify();
    });

    it('skips capture when no attribution signal exists after first touch is stored', () => {
        const { service, httpMock, storage } = setup({
            href: 'https://fooddiary.club/dashboard',
            search: '',
            pathname: '/dashboard',
            referrer: '',
        });
        storage.setJson('local', 'fd_marketing_first_touch', { anonymousId: 'existing', sessionId: 'existing-session', landingPath: '/' });

        service.initialize();

        httpMock.expectNone(`${environment.apiUrls.marketing}/attribution-events`);
        httpMock.verify();
    });

    it('records signup conversion with first-touch attribution', () => {
        const { service, httpMock, storage } = setup();
        storage.setJson('local', 'fd_marketing_first_touch', {
            timestamp: '2026-07-09T10:00:00.000Z',
            anonymousId: 'fd-anon-existing',
            sessionId: 'fd-session-first',
            landingPath: '/food-diary?utm_source=telegram',
            utmSource: 'telegram',
            utmMedium: 'social',
            utmCampaign: 'launch',
        });

        service.recordSignupCompleted();

        const req = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events/signup`);
        expect(req.request.context.get(SKIP_AUTH)).toBe(false);
        expect(req.request.context.get(SKIP_OBSERVABILITY)).toBe(true);
        expect(req.request.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/u);
        expect(req.request.body).toMatchObject({
            anonymousId: 'fd-anon-existing',
            sessionId: 'fd-session-first',
            landingPath: '/food-diary?utm_source=telegram',
            utmSource: 'telegram',
            utmMedium: 'social',
            utmCampaign: 'launch',
        });
        expect(req.request.body).not.toHaveProperty('eventType');
        expect(req.request.body).not.toHaveProperty('userId');
        req.flush(null);
        httpMock.verify();
    });
});

describe('Marketing attribution without a configured build version', () => {
    it.each([
        { action: 'initialize', endpoint: 'attribution-events' },
        { action: 'recordSignupCompleted', endpoint: 'attribution-events/signup' },
    ] as const)('omits the optional build version for $endpoint', ({ action, endpoint }) => {
        const originalVersion = environment.buildVersion;
        try {
            environment.buildVersion = undefined;
            const { service, httpMock } = setup();
            const consent = TestBed.inject(MarketingConsentService);

            service[action]();

            const request = httpMock.expectOne(`${environment.apiUrls.marketing}/${endpoint}`);
            expect(request.request.body).toMatchObject({
                consentNoticeVersion: MARKETING_NOTICE_VERSION,
                consentGrantedAtUtc: consent.grantedAt(),
            });
            expect(request.request.body).not.toHaveProperty('buildVersion');
            request.flush(null);
            httpMock.verify();
        } finally {
            environment.buildVersion = originalVersion;
        }
    });
});

describe('MarketingAttributionService when browser or campaign data is absent', () => {
    it('avoids storage and network activity without an available browser even with existing consent', () => {
        const { service, httpMock, storage } = setup({ available: false });

        service.initialize();
        service.recordSignupCompleted();

        expect(storage.getItem('local', 'fd_marketing_anonymous_id')).toBeNull();
        expect(storage.getItem('local', 'fd_marketing_first_touch')).toBeNull();
        expect(storage.getItem('session', 'fd_marketing_session_capture')).toBeNull();
        httpMock.expectNone(() => true);
        httpMock.verify();
    });

    it('records an organic signup with a fresh visitor when there is no saved first touch', () => {
        const { service, httpMock, storage } = setup({
            href: null,
            pathname: '/verify-email',
            search: null,
        });

        service.recordSignupCompleted();

        const request = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events/signup`);
        expect(storage.getItem('local', 'fd_marketing_anonymous_id')).toMatch(/^fd-anon-/u);
        expect(request.request.body).toMatchObject({
            anonymousId: storage.getItem('local', 'fd_marketing_anonymous_id'),
            sessionId: 'fd-session-test',
            landingPath: '/verify-email',
            consentNoticeVersion: MARKETING_NOTICE_VERSION,
        });
        expect(request.request.body).not.toHaveProperty('referrerHost');
        expect(request.request.body).not.toHaveProperty('utmSource');
        request.flush(null);
        httpMock.verify();
    });

    it('drops a same-site referrer and keeps the organic landing when location information is missing', () => {
        const { service, httpMock, storage } = setup({
            href: null,
            pathname: null,
            search: null,
            referrer: 'https://fooddiary.club/verify-email?token=example',
        });

        service.initialize();

        const request = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events`);
        expect(request.request.body).toMatchObject({ landingPath: '/' });
        expect(request.request.body).not.toHaveProperty('referrerHost');
        expect(storage.getJson('local', 'fd_marketing_first_touch')).toMatchObject({ landingPath: '/' });
        request.flush(null);
        httpMock.verify();
    });
});

describe('MarketingAttributionService identity lifetimes', () => {
    it('copies content and search attribution into a later signup without including the current page query', () => {
        const { service, httpMock, browserWindow } = setup({
            href: 'https://fooddiary.club/food-diary?utm_content=checklist&utm_term=planning',
            search: '?utm_content=checklist&utm_term=planning',
        });
        service.initialize();
        const first = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events`);
        first.flush(null);
        browserWindow.href = 'https://fooddiary.club/verify-email?token=example&utm_source=later';

        service.recordSignupCompleted();

        const signup = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events/signup`);
        expect(signup.request.body).toMatchObject({
            landingPath: '/food-diary?utm_content=checklist&utm_term=planning',
            utmContent: 'checklist',
            utmTerm: 'planning',
        });
        expect(signup.request.body).not.toHaveProperty('utmSource');
        signup.flush(null);
        httpMock.verify();
    });

    it('retains the local visitor across a new session and keeps signup on the first touch', () => {
        const { service, httpMock, storage, session } = setup();
        storage.setItem('local', 'fd_marketing_anonymous_id', 'opaque/visitor');
        service.initialize();
        const first = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events`);
        expect(first.request.body).toMatchObject({ anonymousId: 'opaque/visitor', sessionId: 'fd-session-test' });
        first.flush(null);
        storage.removeItem('session', 'fd_marketing_session_capture');
        session.getSessionId = (): string => 'opaque:new-session';

        service.initialize();
        const second = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events`);
        expect(second.request.body).toMatchObject({ anonymousId: 'opaque/visitor', sessionId: 'opaque:new-session' });
        second.flush(null);
        service.recordSignupCompleted();
        const signup = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events/signup`);
        expect(signup.request.body).toMatchObject({ anonymousId: 'opaque/visitor', sessionId: 'fd-session-test' });
        signup.flush(null);
        httpMock.verify();
    });

    it('decodes legacy first-touch strings without a timestamp or UUID format', () => {
        const { service, httpMock, storage } = setup();
        storage.setJson('local', 'fd_marketing_first_touch', {
            anonymousId: 'legacy opaque visitor',
            sessionId: 'legacy/session',
            landingPath: '/legacy',
            utmSource: 'legacy',
        });
        service.recordSignupCompleted();
        const signup = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events/signup`);
        expect(signup.request.body).toMatchObject({
            anonymousId: 'legacy opaque visitor',
            sessionId: 'legacy/session',
            landingPath: '/legacy',
            utmSource: 'legacy',
        });
        const body = signup.request.body as { timestamp: string };
        expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
        signup.flush(null);
        httpMock.verify();
    });
});

describe('MarketingAttributionService equivalent landing URLs', () => {
    it.each([
        [
            'utm_campaign=spring+sale&utm_term=x%2By+%26+z',
            'utm_campaign=spring%20sale&utm_term=x%2By%20%26%20z',
            '/food-diary?utm_campaign=spring+sale&utm_term=x%2By+%26+z',
        ],
        [
            'utm_campaign=launch&extra=one+two&extra=three?four',
            'utm_campaign=launch&extra=one%20two&extra=three%3Ffour',
            '/food-diary?utm_campaign=launch',
        ],
    ])('does not recapture equivalent query encoding after reload', (original, reencoded, expectedLanding) => {
        const { service, httpMock, storage, browserWindow } = setup({
            href: `https://fooddiary.club/food-diary?${original}`,
            search: `?${original}`,
        });
        service.initialize();
        const first = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events`);
        expect(first.request.body).toMatchObject({ landingPath: expectedLanding });
        first.flush(null);
        browserWindow.href = `https://fooddiary.club/food-diary?${reencoded}`;
        browserWindow.search = `?${reencoded}`;

        service.initialize();

        httpMock.expectNone(`${environment.apiUrls.marketing}/attribution-events`);
        expect(storage.getJson('local', 'fd_marketing_first_touch')).toMatchObject({ landingPath: expectedLanding });
        httpMock.verify();
    });

    it('recognizes a legacy raw capture key after equivalent re-encoding', () => {
        const { service, httpMock, storage } = setup({
            href: 'https://fooddiary.club/food-diary?utm_campaign=spring+sale',
            search: '?utm_campaign=spring+sale',
        });
        storage.setItem('session', 'fd_marketing_session_capture', '/food-diary?utm_campaign=spring%20sale|t.me|||spring sale||');

        service.initialize();

        httpMock.expectNone(`${environment.apiUrls.marketing}/attribution-events`);
        httpMock.verify();
    });

    it('keeps a literal plus distinct from a query space', () => {
        const { service, httpMock, browserWindow } = setup({
            href: 'https://fooddiary.club/food-diary?utm_campaign=spring%2Bsale',
            search: '?utm_campaign=spring%2Bsale',
        });
        service.initialize();
        const first = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events`);
        expect(first.request.body).toMatchObject({ utmCampaign: 'spring+sale' });
        first.flush(null);
        browserWindow.href = 'https://fooddiary.club/food-diary?utm_campaign=spring+sale';
        browserWindow.search = '?utm_campaign=spring+sale';

        service.initialize();

        const second = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events`);
        expect(second.request.body).toMatchObject({ utmCampaign: 'spring sale' });
        second.flush(null);
        httpMock.verify();
    });
});

describe('MarketingAttributionService URL privacy', () => {
    it.each(['/verify-email', '/reset-password', '/auth/telegram', '/auth/telegram/callback', '/mobile/login'])(
        'sanitizes %s before either browser store or request',
        pathname => {
            const search =
                '?token=verification-secret&code=oauth-secret&state=oauth-state&returnUrl=%2Fverify-email%3Ftoken%3Dnested&utm_source=telegram';
            const { service, httpMock, storage } = setup({ href: `https://fooddiary.club${pathname}${search}`, pathname, search });

            service.initialize();

            const request = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events`);
            expect(request.request.body).toMatchObject({
                landingPath: `${pathname}?utm_source=telegram`,
                utmSource: 'telegram',
                referrerHost: 't.me',
            });
            expect(storage.getJson('local', 'fd_marketing_first_touch')).toMatchObject({ landingPath: `${pathname}?utm_source=telegram` });
            for (const value of [
                JSON.stringify(request.request.body),
                storage.getItem('local', 'fd_marketing_first_touch'),
                storage.getItem('session', 'fd_marketing_session_capture'),
            ]) {
                expect(value).not.toMatch(/verification-secret|oauth-secret|oauth-state|nested/u);
            }
            request.flush(null);
            httpMock.verify();
        },
    );
});

describe('MarketingAttributionService historical URL privacy', () => {
    it('scrubs historical browser entries even when capture is skipped without attribution signals', () => {
        const { service, httpMock, storage } = setup({
            href: 'https://fooddiary.club/dashboard',
            pathname: '/dashboard',
            search: '',
            referrer: '',
        });
        storage.setJson('local', 'fd_marketing_first_touch', {
            anonymousId: 'legacy-visitor',
            sessionId: 'legacy-session',
            landingPath: '/verify-email?token=old-secret&utm_source=telegram',
            utmSource: 'telegram',
        });
        storage.setItem('session', 'fd_marketing_session_capture', '/auth/telegram/callback?code=old-code&state=old-state||||||');

        service.initialize();

        httpMock.expectNone(`${environment.apiUrls.marketing}/attribution-events`);
        expect(storage.getJson('local', 'fd_marketing_first_touch')).toMatchObject({
            landingPath: '/verify-email?utm_source=telegram',
            anonymousId: 'legacy-visitor',
        });
        expect(storage.getItem('session', 'fd_marketing_session_capture')).toBe('["/auth/telegram/callback","","","","","",""]');
        httpMock.verify();
    });

    it.each([
        { format: 'ambiguous legacy', sessionCapture: '/verify-email?token=old|secret|t.me|||||' },
        { format: 'truncated JSON', sessionCapture: '["/food-diary","t.me",' },
        { format: 'missing landing path', sessionCapture: '[null,"t.me","","","","",""]' },
    ])('preserves sanitized first touch for signup and discards a $format session capture', ({ sessionCapture }) => {
        const { service, httpMock, storage } = setup();
        storage.setJson('local', 'fd_marketing_first_touch', {
            anonymousId: 'legacy-visitor',
            sessionId: 'legacy-session',
            landingPath: '/verify-email?%74oken=old-secret&utm_source=telegram',
            utmSource: 'telegram',
        });
        storage.setItem('session', 'fd_marketing_session_capture', sessionCapture);

        service.recordSignupCompleted();

        const request = httpMock.expectOne(`${environment.apiUrls.marketing}/attribution-events/signup`);
        expect(request.request.body).toMatchObject({
            landingPath: '/verify-email?utm_source=telegram',
            anonymousId: 'legacy-visitor',
            sessionId: 'legacy-session',
        });
        expect(storage.getItem('local', 'fd_marketing_first_touch')).not.toContain('old-secret');
        expect(storage.getItem('session', 'fd_marketing_session_capture')).toBeNull();
        request.flush(null);
        httpMock.verify();
    });

    it('scrubs a historical raw key before returning for an already captured landing', () => {
        const { service, httpMock, storage } = setup();
        storage.setItem(
            'session',
            'fd_marketing_session_capture',
            '/food-diary?token=old-secret&utm_source=telegram&utm_medium=social&utm_campaign=launch|t.me|telegram|social|launch||',
        );

        service.initialize();

        httpMock.expectNone(`${environment.apiUrls.marketing}/attribution-events`);
        expect(storage.getItem('session', 'fd_marketing_session_capture')).not.toContain('old-secret');
        httpMock.verify();
    });
});

function setup(
    overrides: Partial<BrowserWindowMock> = {},
    allowMarketing = true,
    attributionEnabled = true,
): {
    service: MarketingAttributionService;
    httpMock: HttpTestingController;
    storage: BrowserStorageMock;
    session: { getSessionId: () => string };
    browserWindow: BrowserWindowMock;
} {
    const storage = new BrowserStorageMock();
    if (allowMarketing) {
        storage.setJson('local', 'fd_marketing_consent', {
            version: MARKETING_NOTICE_VERSION,
            allowed: true,
            decidedAt: new Date().toISOString(),
        });
    }
    const browserWindow = new BrowserWindowMock(overrides);
    const session = {
        getSessionId: (): string => 'fd-session-test',
    };

    TestBed.configureTestingModule({
        providers: [
            MarketingAttributionService,
            { provide: MARKETING_ATTRIBUTION_ENABLED, useValue: attributionEnabled },
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: BrowserStorageService, useValue: storage },
            { provide: BrowserWindowService, useValue: browserWindow },
            { provide: ClientTelemetrySessionService, useValue: session },
        ],
    });

    return {
        service: TestBed.inject(MarketingAttributionService),
        httpMock: TestBed.inject(HttpTestingController),
        storage,
        session,
        browserWindow,
    };
}

class BrowserStorageMock {
    private readonly local = new Map<string, string>();
    private readonly session = new Map<string, string>();

    public getItem(scope: 'local' | 'session', key: string): string | null {
        return this.getMap(scope).get(key) ?? null;
    }

    public setItem(scope: 'local' | 'session', key: string, value: string): void {
        this.getMap(scope).set(key, value);
    }

    public removeItem(scope: 'local' | 'session', key: string): void {
        this.getMap(scope).delete(key);
    }

    public getJson(scope: 'local' | 'session', key: string): unknown {
        const value = this.getItem(scope, key);
        return value === null ? null : (JSON.parse(value) as unknown);
    }

    public setJson(scope: 'local' | 'session', key: string, value: unknown): void {
        this.setItem(scope, key, JSON.stringify(value));
    }

    private getMap(scope: 'local' | 'session'): Map<string, string> {
        return scope === 'local' ? this.local : this.session;
    }
}

class BrowserWindowMock {
    public href: string | null = 'https://fooddiary.club/food-diary?utm_source=telegram&utm_medium=social&utm_campaign=launch';
    public search: string | null = '?utm_source=telegram&utm_medium=social&utm_campaign=launch';
    public pathname: string | null = '/food-diary';
    public hostname = 'fooddiary.club';
    public referrer = 'https://t.me/fooddiary';
    public available = true;

    public constructor(overrides: Partial<BrowserWindowMock>) {
        Object.assign(this, overrides);
    }

    public isAvailable(): boolean {
        return this.available;
    }

    public getHref(): string | null {
        return this.href;
    }

    public getSearch(): string | null {
        return this.search;
    }

    public getPathname(): string | null {
        return this.pathname;
    }

    public getHostname(): string | null {
        return this.hostname;
    }

    public getReferrer(): string | null {
        return this.referrer.length > 0 ? this.referrer : null;
    }
}

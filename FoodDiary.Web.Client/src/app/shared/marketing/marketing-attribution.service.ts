import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { environment } from '../../../environments/environment';
import { SKIP_AUTH } from '../../constants/http-context.tokens';
import { SKIP_OBSERVABILITY } from '../../constants/observability-context.tokens';
import { MarketingSdk } from '../api/sdk/generated/api/marketing.service';
import { createSdkConnection, sdkRequestOptions } from '../api/sdk/sdk-connection';
import { ClientTelemetrySessionService } from '../observability/client-telemetry-session.service';
import { BrowserStorageService } from '../platform/browser-storage.service';
import { BrowserWindowService } from '../platform/browser-window.service';
import { MARKETING_NOTICE_VERSION, MarketingConsentService } from './marketing-consent.service';
import { type AnonymousVisitorId, anonymousVisitorId, type MarketingAttributionIdentity, marketingSessionId } from './marketing-identity';
import { sanitizeMarketingLandingPath } from './marketing-landing-path';

type MarketingAttributionPayload = MarketingAttributionIdentity & {
    timestamp: string;
    consentNoticeVersion: string;
    consentGrantedAtUtc: string;
    landingPath: string;
    referrerHost?: string;
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    utmContent?: string;
    utmTerm?: string;
    buildVersion?: string;
};

type MarketingSignupAttributionPayload = MarketingAttributionPayload;
type StoredAttributionPayload = Omit<MarketingAttributionPayload, 'anonymousId' | 'sessionId'> & {
    anonymousId: string;
    sessionId: string;
};
type MarketingUtmFields = Pick<MarketingAttributionPayload, 'utmSource' | 'utmMedium' | 'utmCampaign' | 'utmContent' | 'utmTerm'>;

const ANONYMOUS_ID_STORAGE_KEY = 'fd_marketing_anonymous_id';
const FIRST_TOUCH_STORAGE_KEY = 'fd_marketing_first_touch';
const SESSION_CAPTURE_STORAGE_KEY = 'fd_marketing_session_capture';
const CAPTURE_PART_COUNT = 7;
const ANONYMOUS_ID_PREFIX = 'fd-anon';
const RANDOM_RADIX = 36;

@Service()
export class MarketingAttributionService {
    private readonly consent = inject(MarketingConsentService);
    private readonly http = inject(HttpClient);
    private readonly storage = inject(BrowserStorageService);
    private readonly browserWindow = inject(BrowserWindowService);
    private readonly telemetrySession = inject(ClientTelemetrySessionService);
    private readonly baseUrl = `${environment.apiUrls.marketing}/attribution-events`;
    private readonly sdk = createSdkConnection(MarketingSdk, this.baseUrl, this.http, false);
    private readonly telemetryContext = new HttpContext().set(SKIP_AUTH, true).set(SKIP_OBSERVABILITY, true);
    private readonly authenticatedTelemetryContext = new HttpContext().set(SKIP_OBSERVABILITY, true);

    public constructor() {
        this.consent.changed.pipe(takeUntilDestroyed()).subscribe(allowed => {
            if (allowed) {
                this.initialize();
            } else {
                this.clearIdentifiers();
            }
        });
    }

    private clearIdentifiers(): void {
        this.storage.removeItem('local', ANONYMOUS_ID_STORAGE_KEY);
        this.storage.removeItem('local', FIRST_TOUCH_STORAGE_KEY);
        this.storage.removeItem('session', SESSION_CAPTURE_STORAGE_KEY);
    }

    public initialize(): void {
        if (!this.consent.isAllowed()) {
            this.clearIdentifiers();
            return;
        }
        if (!this.browserWindow.isAvailable()) {
            return;
        }

        this.sanitizeStoredAttribution();
        const payload = this.createPayload();
        if (payload === null || this.wasCapturedInSession(payload)) {
            return;
        }

        this.persistFirstTouch(payload);
        this.markCapturedInSession(payload);
        this.sdk.client
            .postMarketingAttributionEvents(
                { version: this.sdk.version, marketingAttributionHttpRequest: payload, idempotencyKey: crypto.randomUUID() },
                'body',
                false,
                sdkRequestOptions(undefined, this.telemetryContext),
            )
            .subscribe({
                error: () => {
                    // Attribution failures should never affect app flow.
                },
            });
    }

    public recordSignupCompleted(): void {
        if (!this.consent.isAllowed()) {
            this.clearIdentifiers();
            return;
        }
        if (!this.browserWindow.isAvailable()) {
            return;
        }

        this.sanitizeStoredAttribution();
        const source = this.readFirstTouch() ?? this.createOrganicPayload();
        if (source === null) {
            return;
        }
        const payload = this.createSignupPayload(source);
        if (payload === null) {
            return;
        }
        this.sdk.client
            .postMarketingAttributionEventsSignup(
                { version: this.sdk.version, marketingSignupAttributionHttpRequest: payload, idempotencyKey: crypto.randomUUID() },
                'body',
                false,
                sdkRequestOptions(undefined, this.authenticatedTelemetryContext),
            )
            .subscribe({
                error: () => {
                    // Attribution failures should never affect app flow.
                },
            });
    }

    private createPayload(): MarketingAttributionPayload | null {
        const consentGrantedAtUtc = this.consent.grantedAt();
        if (consentGrantedAtUtc === null) {
            return null;
        }
        const landingPath = this.getLandingPath();
        const params = new URLSearchParams(this.browserWindow.getSearch() ?? '');
        const referrerHost = this.getExternalReferrerHost();
        const payload: MarketingAttributionPayload = {
            timestamp: new Date().toISOString(),
            consentNoticeVersion: MARKETING_NOTICE_VERSION,
            consentGrantedAtUtc,
            anonymousId: this.getAnonymousId(),
            sessionId: marketingSessionId(this.telemetrySession.getSessionId()),
            landingPath,
            ...(referrerHost !== null ? { referrerHost } : {}),
            ...this.readUtmParams(params),
            ...(environment.buildVersion !== undefined ? { buildVersion: environment.buildVersion } : {}),
        };

        if (this.hasAttributionSignal(payload) || this.storage.getJson('local', FIRST_TOUCH_STORAGE_KEY) === null) {
            return payload;
        }

        return null;
    }

    private createSignupPayload(source: MarketingAttributionPayload): MarketingSignupAttributionPayload | null {
        const consentGrantedAtUtc = this.consent.grantedAt();
        if (consentGrantedAtUtc === null) {
            return null;
        }
        return {
            timestamp: new Date().toISOString(),
            consentNoticeVersion: MARKETING_NOTICE_VERSION,
            consentGrantedAtUtc,
            anonymousId: source.anonymousId,
            sessionId: source.sessionId,
            landingPath: source.landingPath,
            ...(source.referrerHost !== undefined ? { referrerHost: source.referrerHost } : {}),
            ...(source.utmSource !== undefined ? { utmSource: source.utmSource } : {}),
            ...(source.utmMedium !== undefined ? { utmMedium: source.utmMedium } : {}),
            ...(source.utmCampaign !== undefined ? { utmCampaign: source.utmCampaign } : {}),
            ...(source.utmContent !== undefined ? { utmContent: source.utmContent } : {}),
            ...(source.utmTerm !== undefined ? { utmTerm: source.utmTerm } : {}),
            ...(source.buildVersion !== undefined ? { buildVersion: source.buildVersion } : {}),
        };
    }

    private createOrganicPayload(): MarketingAttributionPayload | null {
        const consentGrantedAtUtc = this.consent.grantedAt();
        if (consentGrantedAtUtc === null) {
            return null;
        }
        return {
            timestamp: new Date().toISOString(),
            consentNoticeVersion: MARKETING_NOTICE_VERSION,
            consentGrantedAtUtc,
            anonymousId: this.getAnonymousId(),
            sessionId: marketingSessionId(this.telemetrySession.getSessionId()),
            landingPath: this.getLandingPath(),
            ...(environment.buildVersion !== undefined ? { buildVersion: environment.buildVersion } : {}),
        };
    }

    private readFirstTouch(): MarketingAttributionPayload | null {
        const consentGrantedAtUtc = this.consent.grantedAt();
        if (consentGrantedAtUtc === null) {
            return null;
        }
        const value = this.storage.getJson('local', FIRST_TOUCH_STORAGE_KEY);
        if (!this.isStoredAttributionPayload(value)) {
            this.storage.removeItem('local', FIRST_TOUCH_STORAGE_KEY);
            return null;
        }

        const payload = {
            ...value,
            consentNoticeVersion: MARKETING_NOTICE_VERSION,
            consentGrantedAtUtc,
            landingPath: sanitizeMarketingLandingPath(value.landingPath),
            anonymousId: anonymousVisitorId(value.anonymousId),
            sessionId: marketingSessionId(value.sessionId),
        };
        this.storage.setJson('local', FIRST_TOUCH_STORAGE_KEY, payload);
        return payload;
    }

    private getLandingPath(): string {
        return sanitizeMarketingLandingPath(this.browserWindow.getHref() ?? this.browserWindow.getPathname() ?? '/');
    }

    private readUtmParams(params: URLSearchParams): Partial<MarketingUtmFields> {
        return {
            ...this.readParam(params, 'utm_source', 'utmSource'),
            ...this.readParam(params, 'utm_medium', 'utmMedium'),
            ...this.readParam(params, 'utm_campaign', 'utmCampaign'),
            ...this.readParam(params, 'utm_content', 'utmContent'),
            ...this.readParam(params, 'utm_term', 'utmTerm'),
        };
    }

    private readParam(params: URLSearchParams, queryKey: string, payloadKey: keyof MarketingUtmFields): Partial<MarketingUtmFields> {
        const value = params.get(queryKey)?.trim();
        return value === undefined || value.length === 0 ? {} : { [payloadKey]: value };
    }

    private getExternalReferrerHost(): string | null {
        const referrer = this.browserWindow.getReferrer();
        if (referrer === null) {
            return null;
        }

        const referrerHost = new URL(referrer).hostname;
        return referrerHost === this.browserWindow.getHostname() ? null : referrerHost;
    }

    private getAnonymousId(): AnonymousVisitorId {
        const stored = this.storage.getItem('local', ANONYMOUS_ID_STORAGE_KEY);
        if (stored !== null && stored.length > 0) {
            return anonymousVisitorId(stored);
        }

        const anonymousId = this.createAnonymousId();
        this.storage.setItem('local', ANONYMOUS_ID_STORAGE_KEY, anonymousId);
        return anonymousId;
    }

    private createAnonymousId(): AnonymousVisitorId {
        const timestamp = Date.now().toString(RANDOM_RADIX);
        const random = Math.random().toString(RANDOM_RADIX).slice(2);
        return anonymousVisitorId(`${ANONYMOUS_ID_PREFIX}-${timestamp}-${random}`);
    }

    private persistFirstTouch(payload: MarketingAttributionPayload): void {
        if (this.storage.getJson('local', FIRST_TOUCH_STORAGE_KEY) !== null) {
            return;
        }

        this.storage.setJson('local', FIRST_TOUCH_STORAGE_KEY, payload);
    }

    private wasCapturedInSession(payload: MarketingAttributionPayload): boolean {
        return this.storage.getItem('session', SESSION_CAPTURE_STORAGE_KEY) === this.getCaptureKey(payload);
    }

    private markCapturedInSession(payload: MarketingAttributionPayload): void {
        this.storage.setItem('session', SESSION_CAPTURE_STORAGE_KEY, this.getCaptureKey(payload));
    }

    private getCaptureKey(payload: MarketingAttributionPayload): string {
        return JSON.stringify([sanitizeMarketingLandingPath(payload.landingPath), ...this.getCaptureMetadata(payload)]);
    }

    private sanitizeStoredAttribution(): void {
        this.readFirstTouch();
        const captured = this.storage.getItem('session', SESSION_CAPTURE_STORAGE_KEY);
        if (captured === null) {
            return;
        }

        let parts: unknown;
        try {
            parts = captured.startsWith('[') ? (JSON.parse(captured) as unknown) : captured.split('|');
        } catch {
            parts = null;
        }

        // Legacy delimiter keys containing a literal pipe have no unambiguous URL boundary.
        if (!Array.isArray(parts) || parts.length !== CAPTURE_PART_COUNT || !parts.every((part: unknown) => typeof part === 'string')) {
            this.storage.removeItem('session', SESSION_CAPTURE_STORAGE_KEY);
            return;
        }

        const [landingPath, ...details] = parts;
        if (landingPath === undefined) {
            this.storage.removeItem('session', SESSION_CAPTURE_STORAGE_KEY);
            return;
        }
        this.storage.setItem(
            'session',
            SESSION_CAPTURE_STORAGE_KEY,
            JSON.stringify([sanitizeMarketingLandingPath(landingPath), ...details]),
        );
    }

    private getCaptureMetadata(payload: MarketingAttributionPayload): string[] {
        return [
            payload.referrerHost ?? '',
            payload.utmSource ?? '',
            payload.utmMedium ?? '',
            payload.utmCampaign ?? '',
            payload.utmContent ?? '',
            payload.utmTerm ?? '',
        ];
    }

    private hasAttributionSignal(payload: MarketingAttributionPayload): boolean {
        return (
            payload.referrerHost !== undefined ||
            payload.utmSource !== undefined ||
            payload.utmMedium !== undefined ||
            payload.utmCampaign !== undefined ||
            payload.utmContent !== undefined ||
            payload.utmTerm !== undefined
        );
    }

    private isStoredAttributionPayload(value: unknown): value is StoredAttributionPayload {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) {
            return false;
        }

        return (
            this.hasStringProperty(value, 'anonymousId') &&
            this.hasStringProperty(value, 'sessionId') &&
            this.hasStringProperty(value, 'landingPath')
        );
    }

    private hasStringProperty(value: object, key: string): boolean {
        return Object.hasOwn(value, key) && typeof Reflect.get(value, key) === 'string';
    }
}

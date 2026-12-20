import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { catchError, defer, finalize, map, type Observable, of, shareReplay, tap, throwError } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { authResponseFromSdk } from '../../../shared/api/sdk/auth-sdk.mapper';
import { TelegramAuthSdk } from '../../../shared/api/sdk/generated/api/telegram-auth.service';
import type { TelegramAuthenticationIntentHttpResponse } from '../../../shared/api/sdk/generated/model/telegram-authentication-intent-http-response';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import { requireSdkFields, sdkEnum } from '../../../shared/api/sdk/sdk-response';
import type { AuthResponse } from '../../../shared/auth/auth.data';
import {
    type TelegramLoginTicket,
    telegramLoginTicket,
    type TelegramOAuthCode,
    type TelegramOAuthState,
} from '../../../shared/auth/telegram-oidc-values';
import { MS_PER_MINUTE, MS_PER_SECOND } from '../../../shared/lib/time.constants';
import { BrowserStorageService } from '../../../shared/platform/browser-storage.service';
import type { TelegramConfiguration, TelegramIntent } from '../models/telegram-auth.data';

const CONFIGURATION_KEY = 'fooddiary.telegram.configuration.v1';
const CONFIGURATION_TTL_MINUTES = 5;
const CONFIGURATION_TTL = CONFIGURATION_TTL_MINUTES * MS_PER_MINUTE;
type ConfigurationRecord = (TelegramConfiguration & { expiresAt: number }) | { retryAt: number };

export class TelegramConfigurationRateLimitError extends Error {
    public constructor(
        public readonly retryAt: number,
        options?: ErrorOptions,
    ) {
        super('Telegram configuration rate limited', options);
        this.name = 'TelegramConfigurationRateLimitError';
    }
}

@Service()
export class TelegramAuthService {
    private readonly http = inject(HttpClient);
    private readonly storage = inject(BrowserStorageService);

    protected readonly baseUrl = `${environment.apiUrls.auth}/telegram`;
    private readonly sdk = createSdkConnection(TelegramAuthSdk, this.baseUrl, this.http);
    private pendingConfiguration?: Observable<TelegramConfiguration>;
    private configurationRecord = readConfigurationRecord(this.storage.getJson('session', CONFIGURATION_KEY));

    public configuration(): Observable<TelegramConfiguration> {
        return defer(() => {
            const record = this.configurationRecord;
            const now = Date.now();
            if (record !== null && 'retryAt' in record && record.retryAt > now) {
                return throwError(() => new TelegramConfigurationRateLimitError(record.retryAt));
            }
            if (record !== null && 'expiresAt' in record && record.expiresAt > now && record.expiresAt <= now + CONFIGURATION_TTL) {
                const { loginEnabled, registrationEnabled, oidcEnabled } = record;
                return of({ loginEnabled, registrationEnabled, oidcEnabled });
            }
            this.pendingConfiguration ??= this.sdk.client.getAuthTelegramConfiguration({ version: this.sdk.version }).pipe(
                map(value => {
                    const flags = readConfiguration(requireSdkFields(value, ['loginEnabled', 'registrationEnabled', 'oidcEnabled']));
                    if (flags === null) {
                        throw new Error('Invalid Telegram configuration flags');
                    }
                    return flags;
                }),
                tap(flags => {
                    this.rememberConfiguration({ ...flags, expiresAt: Date.now() + CONFIGURATION_TTL });
                }),
                catchError((error: unknown) => {
                    if (!(error instanceof HttpErrorResponse) || error.status !== HTTP_STATUS.TooManyRequests) {
                        return throwError(() => error);
                    }
                    const retryAt = configurationRetryAt(error.headers.get('Retry-After'));
                    this.rememberConfiguration({ retryAt });
                    return throwError(() => new TelegramConfigurationRateLimitError(retryAt, { cause: error }));
                }),
                finalize(() => {
                    this.pendingConfiguration = undefined;
                }),
                shareReplay({ bufferSize: 1, refCount: true }),
            );
            return this.pendingConfiguration;
        });
    }

    private rememberConfiguration(record: ConfigurationRecord): void {
        this.configurationRecord = record;
        this.storage.setJson('session', CONFIGURATION_KEY, record);
    }

    public startOidc(link: boolean): Observable<{ authorizationUrl: string }> {
        const params = { version: this.sdk.version };
        return (link ? this.sdk.client.postAuthTelegramOidcStartLink(params) : this.sdk.client.postAuthTelegramOidcStart(params)).pipe(
            map(value => requireSdkFields(value, ['authorizationUrl'])),
        );
    }

    public beginMiniApp(initData: string, link: boolean): Observable<TelegramIntent> {
        const params = { version: this.sdk.version, telegramAuthHttpRequest: { initData } };
        return (
            link ? this.sdk.client.postAuthTelegramMiniAppBeginLink(params) : this.sdk.client.postAuthTelegramMiniAppBegin(params)
        ).pipe(map(intentFromSdk));
    }

    public exchange(code: TelegramOAuthCode, state: TelegramOAuthState): Observable<TelegramIntent> {
        return this.sdk.client
            .postAuthTelegramOidcExchange({ version: this.sdk.version, exchangeTelegramOidcHttpRequest: { code, state } })
            .pipe(map(intentFromSdk));
    }

    public complete(
        ticket: TelegramLoginTicket,
        action: 'login' | 'register' | 'link',
        language?: string,
        timeZoneId?: string,
    ): Observable<AuthResponse> {
        return (
            action === 'link'
                ? this.sdk.client.postAuthTelegramCompleteLink({ version: this.sdk.version, completeTelegramLinkHttpRequest: { ticket } })
                : this.sdk.client.postAuthTelegramComplete({
                      version: this.sdk.version,
                      completeTelegramAuthenticationHttpRequest: { ticket, action, language, timeZoneId },
                  })
        ).pipe(map(authResponseFromSdk));
    }
}

function readConfigurationRecord(value: unknown): ConfigurationRecord | null {
    if (typeof value !== 'object' || value === null) {
        return null;
    }
    if ('retryAt' in value && typeof value.retryAt === 'number' && Number.isFinite(value.retryAt)) {
        return { retryAt: value.retryAt };
    }
    const flags = readConfiguration(value);
    return flags !== null && 'expiresAt' in value && typeof value.expiresAt === 'number' ? { ...flags, expiresAt: value.expiresAt } : null;
}

function readConfiguration(value: unknown): TelegramConfiguration | null {
    if (
        typeof value !== 'object' ||
        value === null ||
        !('loginEnabled' in value) ||
        typeof value.loginEnabled !== 'boolean' ||
        !('registrationEnabled' in value) ||
        typeof value.registrationEnabled !== 'boolean' ||
        !('oidcEnabled' in value) ||
        typeof value.oidcEnabled !== 'boolean'
    ) {
        return null;
    }
    const { loginEnabled, registrationEnabled, oidcEnabled } = value;
    return { loginEnabled, registrationEnabled, oidcEnabled };
}

function configurationRetryAt(header: string | null): number {
    const now = Date.now();
    const value = header?.trim() ?? '';
    const retryAt = /^\d+$/.test(value) ? now + Number(value) * MS_PER_SECOND : Date.parse(value);
    return Number.isFinite(retryAt) ? Math.max(now + MS_PER_SECOND, retryAt) : now + MS_PER_MINUTE;
}

function intentFromSdk(response: TelegramAuthenticationIntentHttpResponse): TelegramIntent {
    const value = requireSdkFields(response, ['ticket', 'nextAction', 'expiresAtUtc']);
    return {
        ...value,
        ticket: telegramLoginTicket(value.ticket),
        nextAction: sdkEnum(value.nextAction, ['login', 'link', 'onboarding'] as const),
    };
}

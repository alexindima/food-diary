import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, retry, tap, throwError, timer } from 'rxjs';

import { AuthService } from '../../../services/auth.service';
import { AuthCookieSessionService } from '../../../shared/auth/auth-cookie-session.service';
import { authReturnUrl } from '../../../shared/auth/auth-return-url';
import type { TelegramOAuthCode, TelegramOAuthState } from '../../../shared/auth/telegram-oidc-values';
import { TelegramWebAppService } from '../../../shared/auth/telegram-web-app.service';
import { getNumberProperty, getStringProperty } from '../../../shared/lib/unknown-value.utils';
import { BrowserStorageService } from '../../../shared/platform/browser-storage.service';
import { BrowserWindowService } from '../../../shared/platform/browser-window.service';
import { TelegramAuthService, TelegramConfigurationRateLimitError } from '../api/telegram-auth.service';
import { isTelegramIntent, type TelegramConfiguration, type TelegramIntent, telegramIntentFromStorage } from '../models/telegram-auth.data';

const INTENT_STORAGE_KEY = 'fooddiary.telegram.intent';
const REDIRECT_STORAGE_KEY = 'fooddiary.telegram.redirect';
// Match the external sign-in attempt lifetime in StartTelegramOidcCommandHandler.
const REDIRECT_LIFETIME_MS = 600_000;
const MAX_TIMER_DELAY_MS = 2_147_483_647;

@Injectable()
export class TelegramAuthFacade {
    private readonly destroyRef = inject(DestroyRef);
    private readonly api = inject(TelegramAuthService);
    private readonly auth = inject(AuthService);
    private readonly cookieSessions = inject(AuthCookieSessionService);
    private readonly browser = inject(BrowserWindowService);
    private readonly storage = inject(BrowserStorageService);
    private readonly telegram = inject(TelegramWebAppService);

    private readonly configurationState = signal<TelegramConfiguration | null>(null);
    public readonly configuration = this.configurationState.asReadonly();
    private readonly configurationStatusState = signal<string | null>(null);
    public readonly configurationStatus = this.configurationStatusState.asReadonly();
    private readonly intentState = signal<TelegramIntent | null>(null);
    public readonly intent = this.intentState.asReadonly();
    private readonly busyState = signal(false);
    public readonly busy = this.busyState.asReadonly();
    private readonly errorKeyState = signal<string | null>(null);
    public readonly errorKey = this.errorKeyState.asReadonly();

    public async loadConfigurationAsync(): Promise<void> {
        this.configurationStatusState.set(null);
        try {
            const request = this.api.configuration().pipe(
                retry({
                    count: 1,
                    delay: (error: unknown) => {
                        if (!(error instanceof TelegramConfigurationRateLimitError)) {
                            return throwError(() => error);
                        }
                        const delayMs = error.retryAt - Date.now();
                        // Longer delays overflow the browser timer and would retry immediately.
                        if (delayMs > MAX_TIMER_DELAY_MS) {
                            return throwError(() => error);
                        }
                        this.configurationStatusState.set('AUTH.TELEGRAM.RETRYING');
                        return timer(delayMs);
                    },
                }),
                takeUntilDestroyed(this.destroyRef),
            );
            this.configurationState.set(await firstValueFrom(request, { defaultValue: null }));
            this.configurationStatusState.set(null);
        } catch {
            this.configurationState.set(null);
            this.configurationStatusState.set('AUTH.TELEGRAM.UNAVAILABLE');
        }
    }

    public restoreIntent(): string | null {
        const record = this.storage.getJson('session', INTENT_STORAGE_KEY);
        const stored = telegramIntentFromStorage(record);
        if (stored !== null) {
            this.intentState.set(stored);
            return authReturnUrl(getStringProperty(record, 'returnUrl'));
        }
        this.clearIntent();
        return null;
    }

    public takeRedirect(state: TelegramOAuthState | null): string | null {
        const record = this.storage.getJson('session', REDIRECT_STORAGE_KEY);
        this.storage.removeItem('session', REDIRECT_STORAGE_KEY);
        const startedAt = getNumberProperty(record, 'startedAt');
        if (state === null || startedAt === undefined || state.length === 0 || state !== getStringProperty(record, 'state')) {
            return null;
        }
        const age = Date.now() - startedAt;
        return age >= 0 && age < REDIRECT_LIFETIME_MS ? authReturnUrl(getStringProperty(record, 'returnUrl')) : null;
    }

    public reportCallbackFailure(reason: 'verification' | 'cancelled'): void {
        this.errorKeyState.set(reason === 'verification' ? 'AUTH.TELEGRAM.VERIFICATION_FAILED' : 'AUTH.TELEGRAM.CANCELLED');
    }

    public clearIntent(): void {
        this.errorKeyState.set(null);
        this.intentState.set(null);
        this.storage.removeItem('session', INTENT_STORAGE_KEY);
        this.storage.removeItem('session', REDIRECT_STORAGE_KEY);
    }

    public async beginAsync(link: boolean, destination: string | null = null): Promise<void> {
        if (this.busy()) {
            return;
        }
        this.busyState.set(true);
        this.clearIntent();
        const returnUrl = authReturnUrl(destination);
        try {
            await this.telegram.initializeAsync();
            const initData = this.telegram.getInitData();
            if (initData !== null) {
                this.saveIntent(await firstValueFrom(this.api.beginMiniApp(initData, link)), returnUrl);
            } else {
                const response = await firstValueFrom(this.api.startOidc(link));
                this.openRedirect(response.authorizationUrl, returnUrl);
            }
        } catch {
            this.errorKeyState.set('AUTH.TELEGRAM.ERROR');
        } finally {
            this.busyState.set(false);
        }
    }

    private openRedirect(authorizationUrl: string, returnUrl: string | null): void {
        if (this.destroyRef.destroyed) {
            return;
        }
        const url = new URL(authorizationUrl);
        if (url.origin !== 'https://oauth.telegram.org' || url.pathname !== '/auth') {
            this.errorKeyState.set('AUTH.TELEGRAM.ERROR');
            return;
        }
        const state = url.searchParams.get('state');
        if (returnUrl !== null && state !== null && state.length > 0) {
            this.storage.setJson('session', REDIRECT_STORAGE_KEY, { state, returnUrl, startedAt: Date.now() });
        }
        this.browser.open(url.href, '_self');
    }

    public async exchangeAsync(code: TelegramOAuthCode, state: TelegramOAuthState, returnUrl: string | null = null): Promise<void> {
        this.busyState.set(true);
        this.clearIntent();
        try {
            this.saveIntent(await firstValueFrom(this.api.exchange(code, state)), authReturnUrl(returnUrl));
        } catch {
            this.reportCallbackFailure('verification');
        } finally {
            this.busyState.set(false);
        }
    }

    public async completeAsync(action: 'login' | 'register' | 'link', language?: string, timeZoneId?: string): Promise<boolean> {
        const intent = this.intent();
        if (intent === null || this.busy() || !isTelegramIntent(intent)) {
            this.errorKeyState.set('AUTH.TELEGRAM.EXPIRED');
            return false;
        }
        this.busyState.set(true);
        this.errorKeyState.set(null);
        try {
            await firstValueFrom(
                this.cookieSessions.run(() =>
                    this.api.complete(intent.ticket, action, language, timeZoneId).pipe(
                        tap(response => {
                            this.auth.acceptExternalAuthentication(response);
                        }),
                    ),
                ),
            );
            this.clearIntent();
            return true;
        } catch {
            this.errorKeyState.set('AUTH.TELEGRAM.ERROR');
            return false;
        } finally {
            this.busyState.set(false);
        }
    }

    private saveIntent(intent: TelegramIntent, returnUrl: string | null): void {
        if (this.destroyRef.destroyed) {
            return;
        }
        this.intentState.set(intent);
        this.storage.setJson('session', INTENT_STORAGE_KEY, returnUrl === null ? intent : { ...intent, returnUrl });
    }
}

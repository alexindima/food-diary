import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, retry, tap, throwError, timer } from 'rxjs';

import { AuthService } from '../../../services/auth.service';
import { AuthCookieSessionService } from '../../../shared/auth/auth-cookie-session.service';
import type { TelegramOAuthCode, TelegramOAuthState } from '../../../shared/auth/telegram-oidc-values';
import { TelegramWebAppService } from '../../../shared/auth/telegram-web-app.service';
import { BrowserStorageService } from '../../../shared/platform/browser-storage.service';
import { BrowserWindowService } from '../../../shared/platform/browser-window.service';
import { TelegramAuthService, TelegramConfigurationRateLimitError } from '../api/telegram-auth.service';
import { isTelegramIntent, type TelegramConfiguration, type TelegramIntent, telegramIntentFromStorage } from '../models/telegram-auth.data';

const INTENT_STORAGE_KEY = 'fooddiary.telegram.intent';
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

    public restoreIntent(): void {
        const stored = telegramIntentFromStorage(this.storage.getJson('session', INTENT_STORAGE_KEY));
        if (stored !== null) {
            this.intentState.set(stored);
        } else {
            this.clearIntent();
        }
    }

    public reportCallbackFailure(reason: 'verification' | 'cancelled'): void {
        this.errorKeyState.set(reason === 'verification' ? 'AUTH.TELEGRAM.VERIFICATION_FAILED' : 'AUTH.TELEGRAM.CANCELLED');
    }

    public clearIntent(): void {
        this.errorKeyState.set(null);
        this.intentState.set(null);
        this.storage.removeItem('session', INTENT_STORAGE_KEY);
    }

    public async beginAsync(link: boolean): Promise<void> {
        if (this.busy()) {
            return;
        }
        this.busyState.set(true);
        this.clearIntent();
        try {
            await this.telegram.initializeAsync();
            const initData = this.telegram.getInitData();
            if (initData !== null) {
                this.saveIntent(await firstValueFrom(this.api.beginMiniApp(initData, link)));
            } else {
                const response = await firstValueFrom(this.api.startOidc(link));
                const url = new URL(response.authorizationUrl);
                if (url.origin !== 'https://oauth.telegram.org' || url.pathname !== '/auth') {
                    this.errorKeyState.set('AUTH.TELEGRAM.ERROR');
                    return;
                }
                this.browser.open(url.href, '_self');
            }
        } catch {
            this.errorKeyState.set('AUTH.TELEGRAM.ERROR');
        } finally {
            this.busyState.set(false);
        }
    }

    public async exchangeAsync(code: TelegramOAuthCode, state: TelegramOAuthState): Promise<void> {
        this.busyState.set(true);
        this.clearIntent();
        try {
            this.saveIntent(await firstValueFrom(this.api.exchange(code, state)));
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

    private saveIntent(intent: TelegramIntent): void {
        this.intentState.set(intent);
        this.storage.setJson('session', INTENT_STORAGE_KEY, intent);
    }
}

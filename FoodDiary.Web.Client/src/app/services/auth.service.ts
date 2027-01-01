import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { computed, DestroyRef, effect, inject, PLATFORM_ID, Service, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HTTP_STATUS } from 'fd-api/http-status';
import { catchError, defer, finalize, firstValueFrom, from, map, type Observable, of, shareReplay, switchMap, tap, timeout } from 'rxjs';

import { environment } from '../../environments/environment';
import { authResponseFromSdk, browserSessionResponseFromSdk } from '../shared/api/sdk/auth-sdk.mapper';
import { AuthSdk } from '../shared/api/sdk/generated/api/auth.service';
import type { AuthEmailCodeSdk } from '../shared/api/sdk/generated/api/auth-email-code.service';
import type { AuthPasskeysSdk } from '../shared/api/sdk/generated/api/auth-passkeys.service';
import { createSdkConnection, sdkRequestOptions } from '../shared/api/sdk/sdk-connection';
import { requireSdkFields } from '../shared/api/sdk/sdk-response';
import { userFromSdk } from '../shared/api/sdk/user-sdk.mapper';
import type { TelegramAccountClient } from '../shared/api/telegram-account-client';
import type {
    AuthResponse,
    ConfirmPasswordResetRequest,
    EmailCodeLogin,
    LoginRequest,
    PasswordResetRequest,
    RegisterRequest,
    RestoreAccountRequest,
    TelegramDisconnectConfirmation,
} from '../shared/auth/auth.data';
import { AuthCookieSessionService } from '../shared/auth/auth-cookie-session.service';
import { ACCOUNT_ACCESS_STORAGE_KEY, AuthMetadataStorageService } from '../shared/auth/auth-metadata-storage.service';
import { AuthRecoveryStateService, type PendingLogout } from '../shared/auth/auth-recovery-state.service';
import { BrowserSessionStateService } from '../shared/auth/browser-session-state.service';
import { EmailVerificationCooldownService } from '../shared/auth/email-verification-cooldown.service';
import type { GoogleLoginRequest } from '../shared/auth/google-auth.data';
import type { PasskeyLogin, PasskeyOptions } from '../shared/auth/passkey.data';
import { PasskeyOfferService } from '../shared/auth/passkey-offer.service';
import { SessionEventsService } from '../shared/auth/session-events.service';
import type { TelegramDiaryPreview } from '../shared/auth/telegram-diary.data';
import type { TelegramOAuthCode, TelegramOAuthState } from '../shared/auth/telegram-oidc-values';
import { TelegramWebAppService } from '../shared/auth/telegram-web-app.service';
import { LocalizationService } from '../shared/i18n/localization.service';
import { fallbackApiError, rethrowApiError } from '../shared/lib/api-error.utils';
import { getStringProperty } from '../shared/lib/unknown-value.utils';
import { MeasurementSystemService } from '../shared/measurements/measurement-system.service';
import type { User } from '../shared/models/user.data';
import { BrowserWindowService } from '../shared/platform/browser-window.service';
import { PwaInstallService } from '../shared/service-worker/pwa-install.service';
import { ThemeService } from '../shared/theme/theme.service';
import { JwtDecoderService } from './jwt-decoder.service';
import { NavigationService } from './navigation.service';

const REJECTED_SESSION_STATUSES: ReadonlySet<number> = new Set([HTTP_STATUS.Unauthorized, HTTP_STATUS.Forbidden]);
const SESSION_ACTIVITY_REVALIDATION_MS = 3_600_000;
const SESSION_RESTORATION_TIMEOUT_MS = 30_000;

@Service()
export class AuthService {
    private readonly pwa = inject(PwaInstallService);
    private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
    private readonly destroyRef = inject(DestroyRef);
    private readonly document = inject(DOCUMENT);
    private readonly navigationService = inject(NavigationService);
    private readonly emailVerificationCooldown = inject(EmailVerificationCooldownService);
    private readonly sessionEvents = inject(SessionEventsService);
    private readonly cookieSessions = inject(AuthCookieSessionService);
    private readonly browserWindow = inject(BrowserWindowService);
    private readonly browserSession = inject(BrowserSessionStateService);
    private readonly telegramWebApp = inject(TelegramWebAppService);
    private readonly localizationService = inject(LocalizationService);
    private readonly themeService = inject(ThemeService);
    private readonly measurements = inject(MeasurementSystemService);
    private readonly passkeyOffer = inject(PasskeyOfferService);
    private readonly authMetadata = inject(AuthMetadataStorageService);
    private readonly recovery = inject(AuthRecoveryStateService);
    private readonly jwtDecoder = inject(JwtDecoderService);
    private readonly http = inject(HttpClient);

    private persistenceAttemptSessionId: string | null = null;
    protected readonly baseUrl = environment.apiUrls.auth;
    private readonly sdk = createSdkConnection(AuthSdk, this.baseUrl, this.http);
    private telegram: TelegramAccountClient | undefined;
    private readonly session = signal<AuthResponse | null>(null);
    private readonly authReadySignal = signal(false);
    private readonly emailConfirmedSignal = signal<boolean | null>(null);
    private readonly mustChangePasswordSignal = signal(false);
    private refreshInFlight$: Observable<boolean> | null = null;
    private sessionRestorePromise: Promise<boolean> | null = null;
    private sessionVersion = 0;
    private lastRenewalAttemptAt = Date.now();

    public readonly isAuthenticated = computed(() => this.session() !== null);
    public readonly isEmailConfirmed = computed(() => this.emailConfirmedSignal() ?? true);
    public readonly requiresEmailVerification = computed(
        () => !this.isEmailConfirmed() && this.session()?.user.email !== null && this.session()?.user.email !== undefined,
    );
    public readonly mustChangePassword = this.mustChangePasswordSignal.asReadonly();
    public readonly isAdmin = computed(() => this.hasRole('Admin'));
    public readonly isPremium = computed(() => this.hasRole('Premium'));
    public readonly isDietologist = computed(() => this.hasRole('Dietologist'));
    public readonly isImpersonating = computed(
        () => this.session()?.impersonationContext !== null && this.session()?.impersonationContext !== undefined,
    );
    public readonly impersonationReason = computed(() => this.session()?.impersonationReason ?? null);
    public readonly isAuthReady = this.authReadySignal.asReadonly();

    public constructor() {
        this.pwa.initialize();
        effect(() => {
            const session = this.session();
            if (session === null || !this.pwa.shouldRememberSession()) {
                this.persistenceAttemptSessionId = null;
                return;
            }
            if (
                session.rememberMe !== true &&
                session.sessionId !== undefined &&
                session.sessionId !== null &&
                session.sessionId !== this.persistenceAttemptSessionId &&
                !this.browserSession.telegram &&
                !this.isImpersonating()
            ) {
                this.persistenceAttemptSessionId = session.sessionId;
                untracked(() => {
                    void firstValueFrom(this.refreshSession());
                });
            }
        });
        // Previous browser bearer credentials are deliberately not restored.
        this.authMetadata.clearTabSession();
        const stop = this.browserWindow.onLocalStorageChange(event => {
            if (
                this.recovery.isLogoutStorageKey(event.key) &&
                this.recovery.pendingLogout() !== null &&
                this.recovery.pendingLogout()?.sessionId === this.browserSession.sessionId()
            ) {
                this.invalidateLocalSession(false);
                return;
            }
            if (this.isImpersonating() || event.key !== ACCOUNT_ACCESS_STORAGE_KEY) {
                return;
            }
            const owner = this.getUserId();
            if (owner !== null && this.authMetadata.hasForeignSession(owner)) {
                this.invalidateLocalSession();
            } else if (owner !== null) {
                void firstValueFrom(this.refreshSession());
            }
        });
        this.destroyRef.onDestroy(stop);
        this.observeSessionActivity();
    }

    private observeSessionActivity(): void {
        if (!this.isBrowser) {
            return;
        }
        const renew = (): void => {
            if (
                this.document.visibilityState === 'hidden' ||
                !this.isAuthenticated() ||
                this.browserSession.telegram ||
                this.browserSession.contextId() !== null ||
                this.recovery.pendingLogout() !== null
            ) {
                return;
            }
            const now = Date.now();
            if (now - this.lastRenewalAttemptAt < SESSION_ACTIVITY_REVALIDATION_MS) {
                return;
            }
            this.lastRenewalAttemptAt = now;
            void firstValueFrom(this.refreshSession());
        };
        const events = ['pointerdown', 'keydown', 'visibilitychange'] as const;
        events.forEach(event => {
            this.document.addEventListener(event, renew, { passive: true });
        });
        this.destroyRef.onDestroy(() => {
            events.forEach(event => {
                this.document.removeEventListener(event, renew);
            });
        });
    }

    public async restoreSessionAsync(): Promise<User | undefined> {
        if (!this.isBrowser) {
            this.authReadySignal.set(true);
            return;
        }
        if (this.authReadySignal()) {
            return;
        }
        const version = this.sessionVersion;
        this.sessionRestorePromise ??= this.restoreSessionInternalAsync().finally(() => {
            this.authReadySignal.set(this.recovery.issue() === null);
            this.sessionRestorePromise = null;
        });
        const restored = await this.sessionRestorePromise;
        // Return only a newly restored snapshot. A ready session may predate profile edits.
        return restored && version === this.sessionVersion ? this.session()?.user : undefined;
    }

    public async ensureSessionReadyAsync(): Promise<void> {
        await this.restoreSessionAsync();
    }

    public login(data: LoginRequest): Observable<AuthResponse> {
        return this.requestLogin(data);
    }

    private requestLogin(data: LoginRequest, sessionVersion?: number): Observable<AuthResponse> {
        const loginData = {
            email: data.email,
            password: data.password,
            rememberMe: data.rememberMe || this.pwa.shouldRememberSession(),
            expectedUserId: data.expectedUserId,
        };
        return this.cookieSessions.run(() => {
            this.assertLoginOwner(sessionVersion);
            const startedAt = sessionVersion === undefined && data.expectedUserId === undefined ? Date.now() : undefined;
            return this.sdk.client.postAuthLogin({ version: this.sdk.version, loginHttpRequest: loginData }).pipe(
                map(authResponseFromSdk),
                catchError((error: unknown) => rethrowApiError('Login error', error)),
                tap(response => {
                    this.assertLoginOwner(sessionVersion);
                    this.onLogin(response, loginData.rememberMe, startedAt);
                }),
            );
        });
    }

    private assertLoginOwner(sessionVersion: number | undefined): void {
        if (sessionVersion !== undefined && sessionVersion !== this.sessionVersion) {
            throw new Error('Authentication session changed');
        }
    }

    public register(data: RegisterRequest): Observable<AuthResponse> {
        return this.cookieSessions.run(() =>
            this.sdk.client
                .postAuthRegister({
                    version: this.sdk.version,
                    registerHttpRequest: {
                        email: data.email,
                        password: data.password,
                        language: data.language,
                        clientOrigin: this.getClientOrigin(),
                    },
                })
                .pipe(
                    map(authResponseFromSdk),
                    tap(response => {
                        this.onLogin(response, false, 'registration');
                        this.emailVerificationCooldown.markSent(response.user.id);
                    }),
                    catchError((error: unknown) => rethrowApiError('Register error', error)),
                ),
        );
    }

    public verifyEmail(userId: string, token: string): Observable<void> {
        return defer(() => {
            const verificationVersion = this.sessionVersion;
            const owner = this.getUserId();
            return this.sdk.client.postAuthVerifyEmail({ version: this.sdk.version, verifyEmailHttpRequest: { userId, token } }).pipe(
                tap(() => {
                    if (
                        owner === userId &&
                        verificationVersion === this.sessionVersion &&
                        this.getUserId() === userId &&
                        this.isAuthenticated()
                    ) {
                        this.setEmailConfirmed(true);
                    }
                }),
                catchError((error: unknown) => rethrowApiError('Verify email error', error)),
            );
        });
    }

    public resendEmailVerification(): Observable<void> {
        return defer(() => {
            const owner = this.getUserId();
            return this.sdk.client
                .postAuthVerifyEmailResend({
                    version: this.sdk.version,
                    resendEmailVerificationHttpRequest: { clientOrigin: this.getClientOrigin() },
                })
                .pipe(
                    tap(() => {
                        this.emailVerificationCooldown.markSent(owner);
                    }),
                    catchError((error: unknown) => rethrowApiError('Resend email verification error', error)),
                );
        });
    }

    public restoreAccount(data: RestoreAccountRequest, rememberMe = false): Observable<AuthResponse> {
        const remembered = rememberMe || this.pwa.shouldRememberSession();
        return this.cookieSessions.run(() =>
            this.sdk.client
                .postAuthRestore({
                    version: this.sdk.version,
                    restoreAccountHttpRequest: {
                        email: data.email,
                        password: data.password,
                        rememberMe: remembered,
                    },
                })
                .pipe(
                    map(authResponseFromSdk),
                    tap(response => {
                        this.onLogin(response, remembered);
                    }),
                    catchError((error: unknown) => rethrowApiError('Restore account error', error)),
                ),
        );
    }

    public requestEmailLoginCode(email: string, language: string, existingAccountOnly = false): Observable<void> {
        const restricted = existingAccountOnly || this.browserSession.telegram;
        return this.emailCodeSdk().pipe(
            switchMap(({ client, version }) =>
                client.postAuthEmailCodeRequest({
                    version,
                    requestEmailLoginCodeHttpRequest: { email, language, ...(restricted ? { existingAccountOnly: true } : {}) },
                }),
            ),
        );
    }

    public loginWithEmailCode(data: EmailCodeLogin): Observable<AuthResponse> {
        const rememberMe = data.rememberMe || this.pwa.shouldRememberSession();
        const sessionVersion = this.sessionVersion;
        const startedAt = data.expectedUserId === undefined ? Date.now() : undefined;
        return this.emailCodeSdk().pipe(
            switchMap(({ client, version }) =>
                this.cookieSessions.run(() => {
                    this.assertLoginOwner(sessionVersion);
                    const emailCodeLoginHttpRequest = {
                        ...data,
                        rememberMe,
                        ...(this.browserSession.telegram ? { existingAccountOnly: true } : {}),
                    };
                    return client.postAuthEmailCodeLogin({ version, emailCodeLoginHttpRequest }).pipe(
                        map(authResponseFromSdk),
                        tap(response => {
                            this.assertLoginOwner(sessionVersion);
                            this.onLogin(response, rememberMe, startedAt);
                        }),
                    );
                }),
            ),
        );
    }

    private emailCodeSdk(): Observable<ReturnType<typeof createSdkConnection<AuthEmailCodeSdk>>> {
        return defer(() => from(import('../shared/api/sdk/generated/api/auth-email-code.service'))).pipe(
            map(({ AuthEmailCodeSdk }) => createSdkConnection(AuthEmailCodeSdk, this.baseUrl, this.http)),
        );
    }

    public getPasskeyLoginOptions(): Observable<PasskeyOptions> {
        return this.passkeySdk().pipe(
            switchMap(({ client, version }) => client.postAuthPasskeysLoginOptions({ version })),
            map(value => requireSdkFields(value, ['optionsJson', 'state'])),
        );
    }

    public loginWithPasskey(data: PasskeyLogin): Observable<AuthResponse> {
        const rememberMe = data.rememberMe || this.pwa.shouldRememberSession();
        const sessionVersion = this.sessionVersion;
        return this.passkeySdk().pipe(
            switchMap(({ client, version }) =>
                this.cookieSessions.run(() => {
                    this.assertLoginOwner(sessionVersion);
                    return client.postAuthPasskeysLoginVerify({ version, passkeyLoginHttpRequest: { ...data, rememberMe } }).pipe(
                        map(authResponseFromSdk),
                        tap(response => {
                            this.assertLoginOwner(sessionVersion);
                            this.onLogin(response, rememberMe);
                        }),
                    );
                }),
            ),
            takeUntilDestroyed(this.destroyRef),
        );
    }

    private passkeySdk(): Observable<ReturnType<typeof createSdkConnection<AuthPasskeysSdk>>> {
        return defer(() => from(import('../shared/api/sdk/generated/api/auth-passkeys.service'))).pipe(
            map(({ AuthPasskeysSdk }) => createSdkConnection(AuthPasskeysSdk, this.baseUrl, this.http)),
        );
    }

    public loginWithGoogle(data: GoogleLoginRequest): Observable<AuthResponse> {
        const startedAt = data.expectedUserId === undefined ? Date.now() : undefined;
        return this.cookieSessions.run(() =>
            this.sdk.client.postAuthGoogle({ version: this.sdk.version, googleLoginHttpRequest: { ...data, rememberMe: true } }).pipe(
                map(authResponseFromSdk),
                tap(response => {
                    this.onLogin(response, true, startedAt);
                }),
                catchError((error: unknown) => rethrowApiError('Google login error', error)),
            ),
        );
    }

    public linkGoogle(credential: string): Observable<User> {
        return this.sdk.client.postAuthGoogleLink({ version: this.sdk.version, googleLoginHttpRequest: { credential } }).pipe(
            map(userFromSdk),
            catchError((error: unknown) => rethrowApiError('Google link error', error)),
        );
    }

    public unlinkTelegram(initData: string): Observable<void> {
        return this.withTelegramSdk(client => client.unlink(initData));
    }

    public disconnectTelegram(owner: User['id'], confirmation: TelegramDisconnectConfirmation): Observable<User> {
        const version = this.sessionVersion;
        return this.cookieSessions.run(() => {
            if (this.getUserId() !== owner || version !== this.sessionVersion) {
                throw new Error('Account changed');
            }

            const rememberMe = confirmation.googleCredential !== undefined || this.authMetadata.isRemembered();
            return this.withTelegramSdk(client => client.disconnect(confirmation, rememberMe)).pipe(
                map(response => {
                    if (this.getUserId() !== owner || version !== this.sessionVersion || response.user.id !== owner) {
                        throw new Error('Account changed');
                    }

                    this.onLogin(response, rememberMe);
                    return response.user;
                }),
            );
        });
    }

    public completeTelegramUnlink(code: TelegramOAuthCode, state: TelegramOAuthState): Observable<void> {
        return this.withTelegramSdk(client => client.completeUnlink(code, state));
    }

    public requestTelegramBackupEmail(email: string, initData: string): Observable<void> {
        return this.withTelegramSdk(client => client.requestBackupEmail(email, initData));
    }

    public verifyTelegramBackupEmail(userId: string, token: string): Observable<string | null> {
        return this.withTelegramSdk(client => client.verifyBackupEmail(userId, token));
    }

    public transferTelegramDiary(ticket: string, useTelegramGoals?: boolean): Observable<TelegramDiaryPreview> {
        return this.withTelegramSdk(client => client.transferDiary(ticket, useTelegramGoals));
    }

    public startTelegramBackupEmail(email: string): Observable<{ authorizationUrl: string }> {
        return this.withTelegramSdk(client => client.startBackupEmail(email));
    }

    public completeTelegramBackupEmail(code: TelegramOAuthCode, state: TelegramOAuthState): Observable<void> {
        return this.withTelegramSdk(client => client.completeBackupEmail(code, state));
    }

    private withTelegramSdk<T>(request: (client: TelegramAccountClient) => Observable<T>): Observable<T> {
        return defer(() => {
            if (this.telegram !== undefined) {
                return request(this.telegram);
            }

            const owner = this.getUserId();
            const sessionVersion = this.sessionVersion;
            return from(import('../shared/api/telegram-account-client')).pipe(
                switchMap(({ TelegramAccountClient }) => {
                    if (sessionVersion !== this.sessionVersion || owner !== this.getUserId()) {
                        throw new Error('Account changed');
                    }
                    this.telegram ??= new TelegramAccountClient(this.baseUrl, this.http);
                    return request(this.telegram);
                }),
            );
        }).pipe(takeUntilDestroyed(this.destroyRef));
    }

    public requestPasswordReset(data: PasswordResetRequest): Observable<void> {
        return this.sdk.client
            .postAuthPasswordResetRequest({
                version: this.sdk.version,
                requestPasswordResetHttpRequest: {
                    email: data.email,
                    clientOrigin: this.getClientOrigin(),
                },
            })
            .pipe(catchError((error: unknown) => rethrowApiError('Password reset request error', error)));
    }

    public confirmPasswordReset(data: ConfirmPasswordResetRequest): Observable<AuthResponse> {
        return this.cookieSessions.run(() =>
            this.sdk.client.postAuthPasswordResetConfirm({ version: this.sdk.version, confirmPasswordResetHttpRequest: data }).pipe(
                map(authResponseFromSdk),
                tap(response => {
                    this.onLogin(response, false);
                }),
                catchError((error: unknown) => rethrowApiError('Password reset confirm error', error)),
            ),
        );
    }

    public startAdminSso(): Observable<AdminSsoStartResponse> {
        return this.sdk.client
            .postAuthAdminSsoStart({ version: this.sdk.version })
            .pipe(map(value => requireSdkFields(value, ['code', 'expiresAtUtc'])));
    }

    public refreshSession(): Observable<boolean> {
        if (this.recovery.pendingLogout() !== null || !this.recovery.canRetry()) {
            return of(false);
        }
        if (this.refreshInFlight$ !== null) {
            return this.refreshInFlight$;
        }
        const version = this.sessionVersion;
        const owner = this.getUserId();
        const sessionId = this.browserSession.sessionId();
        const contextId = this.browserSession.contextId();
        const usesTelegramRefresh = this.browserSession.telegram && contextId === null;
        const request = usesTelegramRefresh
            ? this.sdk.client.postAuthRefresh({ version: this.sdk.version, refreshTokenHttpRequest: {} }).pipe(map(authResponseFromSdk))
            : this.sdk.client
                  .postAuthSession(
                      { version: this.sdk.version, rememberMe: contextId === null && this.pwa.shouldRememberSession() ? true : undefined },
                      'response',
                      false,
                      sdkRequestOptions(this.pendingLogoutHeaders({ sessionId, contextId, telegram: this.browserSession.telegram })),
                  )
                  .pipe(map(browserSessionResponseFromSdk));
        const pending = this.cookieSessions
            .run(() =>
                defer(() => {
                    if (version !== this.sessionVersion || this.recovery.pendingLogout() !== null) {
                        return of(false);
                    }
                    return request.pipe(
                        timeout(SESSION_RESTORATION_TIMEOUT_MS),
                        map(response => {
                            if (version !== this.sessionVersion || this.recovery.pendingLogout() !== null) {
                                return false;
                            }
                            if (response === null) {
                                this.clearRestoredSession(owner);
                                return false;
                            }
                            if (
                                (owner !== null && response.user.id !== owner) ||
                                (sessionId !== null && response.sessionId !== sessionId) ||
                                (contextId !== null && response.impersonationContext !== contextId)
                            ) {
                                this.invalidateLocalSession();
                                return false;
                            }
                            this.applyAuthenticatedSession(response);
                            this.recovery.restorationSucceeded();
                            this.authReadySignal.set(true);
                            return true;
                        }),
                        catchError((error: unknown) => {
                            if (version === this.sessionVersion) {
                                if (this.isRejectedSession(error, usesTelegramRefresh)) {
                                    this.clearRestoredSession(owner);
                                } else {
                                    this.recovery.restorationFailed(
                                        error instanceof HttpErrorResponse ? error.headers.get('Retry-After') : null,
                                    );
                                }
                            }
                            return of(false);
                        }),
                    );
                }),
            )
            .pipe(
                finalize(() => {
                    if (this.refreshInFlight$ === pending) {
                        this.refreshInFlight$ = null;
                    }
                }),
                shareReplay({ bufferSize: 1, refCount: true }),
            );
        this.refreshInFlight$ = pending;
        return pending;
    }

    private clearRestoredSession(owner: string | null): void {
        this.recovery.restorationSucceeded();
        this.authReadySignal.set(true);
        if (owner === null) {
            this.clearSession();
        } else {
            this.invalidateLocalSession();
        }
    }

    private isRejectedSession(error: unknown, usesTelegramRefresh: boolean): boolean {
        if (!(error instanceof HttpErrorResponse)) {
            return false;
        }
        // A fresh Mini App has no refresh cookie yet. The token endpoint reports
        // that absence as a required-field error; signed Telegram login must still run.
        return (
            REJECTED_SESSION_STATUSES.has(error.status) ||
            (usesTelegramRefresh &&
                error.status === HTTP_STATUS.BadRequest &&
                getStringProperty(error.error, 'error') === 'Validation.Required')
        );
    }

    public async onLogoutAsync(redirectToAuth = false): Promise<void> {
        await this.endSessionAsync(async () => this.navigateAfterSessionEndAsync(redirectToAuth));
    }

    public async logoutForAccountSwitchAsync(returnUrl: string, owner: Pick<DestroyRef, 'destroyed'>): Promise<void> {
        await this.endSessionAsync(async () => {
            if (!owner.destroyed) {
                await this.sessionEvents.runSessionEndNavigationAsync(async () =>
                    this.navigationService.navigateToAuthAsync('login', returnUrl),
                );
            }
        });
    }

    private async endSessionAsync(navigateAsync: () => Promise<void>): Promise<void> {
        if (this.browserSession.telegram) {
            await this.telegramWebApp.suppressAutomaticSignInAsync();
        }
        if (this.recovery.pendingLogout() !== null && !this.isAuthenticated()) {
            await this.retryPendingLogoutAsync();
            return;
        }
        const pending = this.currentLogoutSelection();
        const impersonating = this.isImpersonating();
        this.recovery.beginLogout(pending);
        const cleanup = this.sessionEvents.prepareSessionEnd();
        this.clearSession();
        const version = this.sessionVersion;
        if (!impersonating) {
            this.authMetadata.clearAll();
            this.localizationService.clearStoredLanguage();
        }
        if (cleanup !== null) {
            await cleanup;
        }
        if (version !== this.sessionVersion) {
            return;
        }
        await this.retryPendingLogoutAsync();
        if (version !== this.sessionVersion) {
            return;
        }
        await navigateAsync();
    }

    public async retryPendingLogoutAsync(): Promise<void> {
        const pending = this.recovery.pendingLogout();
        if (pending === null || this.recovery.busy() || !this.recovery.canRetry()) {
            return;
        }
        this.recovery.busy.set(true);
        try {
            const headers = this.pendingLogoutHeaders(pending);
            await firstValueFrom(
                this.cookieSessions.run(() =>
                    this.sdk.client.postAuthLogout(
                        { version: this.sdk.version, refreshTokenHttpRequest: {} },
                        'body',
                        false,
                        sdkRequestOptions(headers),
                    ),
                ),
            );
            this.recovery.confirmLogout(pending);
        } catch (error: unknown) {
            this.handleLogoutFailure(error, pending);
        } finally {
            this.recovery.busy.set(false);
        }
        if (this.recovery.issue() === null && !this.isAuthenticated()) {
            this.authReadySignal.set(true);
        }
    }

    private currentLogoutSelection(): PendingLogout {
        const tokenSession = this.jwtDecoder.decodePayload(this.getToken() ?? '')?.['refresh_session_id'];
        return {
            sessionId: this.browserSession.sessionId() ?? (typeof tokenSession === 'string' ? tokenSession : null),
            contextId: this.browserSession.contextId(),
            telegram: this.browserSession.telegram,
        };
    }

    private pendingLogoutHeaders(pending: PendingLogout): HttpHeaders {
        let headers = new HttpHeaders({ 'X-FoodDiary-Client': pending.telegram ? 'telegram' : 'web' });
        if (pending.sessionId !== null) {
            headers = headers.set('X-FoodDiary-Session', pending.sessionId);
        }
        if (pending.contextId !== null) {
            headers = headers.set('X-FoodDiary-Context', pending.contextId);
        }
        return headers;
    }

    private handleLogoutFailure(error: unknown, pending: PendingLogout): void {
        if (this.recovery.pendingLogout() !== pending) {
            return;
        }
        if (
            error instanceof HttpErrorResponse &&
            error.status === HTTP_STATUS.Unauthorized &&
            getStringProperty(error.error, 'error') === 'Authentication.SessionChanged'
        ) {
            this.recovery.confirmLogout(pending);
        } else {
            this.recovery.restorationFailed(error instanceof HttpErrorResponse ? error.headers.get('Retry-After') : null);
        }
    }

    /** Only the explicitly supported Telegram token transport has an access token, held in memory. */
    public getToken(): string | null {
        return this.session()?.accessToken ?? null;
    }

    public getSessionKey(): string | null {
        const current = this.session();
        return current?.sessionId ?? current?.impersonationContext ?? current?.accessToken ?? null;
    }

    public sessionHubUrl(url: string): string {
        return this.browserSession.hubUrl(url);
    }

    public getUserId(): string | null {
        return this.session()?.user.id ?? null;
    }

    public setEmailConfirmed(value: boolean): void {
        this.emailConfirmedSignal.set(value);
        this.authMetadata.setEmailConfirmed(value);
    }

    public async completeRequiredPasswordChangeAsync(newPassword: string): Promise<void> {
        const owner = this.session()?.user;
        if (owner === undefined || owner.email === null || owner.email.length === 0) {
            throw new Error('Missing session email');
        }
        await firstValueFrom(
            this.requestLogin(
                { email: owner.email, password: newPassword, rememberMe: this.authMetadata.isRemembered(), expectedUserId: owner.id },
                this.sessionVersion,
            ),
        );
    }

    private onLogin(response: AuthResponse, rememberMe: boolean, signIn?: number | 'registration'): void {
        this.sessionVersion++;
        this.refreshInFlight$ = null;
        this.recovery.clear();
        this.browserSession.setContext(null);
        this.applyAuthenticatedSession(response, rememberMe);
        if (
            signIn !== undefined &&
            this.browserSession.sessionId() !== null &&
            !this.browserSession.telegram &&
            !this.isImpersonating() &&
            !this.mustChangePassword()
        ) {
            this.passkeyOffer.recordSignIn(response.user.id, signIn);
        } else {
            this.passkeyOffer.clear();
        }
        this.sessionEvents.notifyAuthenticated();
    }

    public acceptExternalAuthentication(response: AuthResponse, rememberMe = false, startedAt?: number): void {
        this.onLogin(response, rememberMe, startedAt);
    }

    private applyAuthenticatedSession(response: AuthResponse, rememberMe?: boolean): void {
        if (!this.browserSession.telegram && response.accessToken !== undefined) {
            throw new Error('Unexpected bearer credential in a browser session response');
        }
        this.initializeSessionMeasurements(response.user, rememberMe !== undefined);
        this.session.set(response);
        this.browserSession.sessionId.set(response.sessionId ?? null);
        this.browserSession.setContext(response.impersonationContext ?? null);
        this.authMetadata.bindOwner(response.user.id);
        this.authMetadata.setRemembered(response.rememberMe ?? rememberMe ?? false);
        if (!this.isImpersonating()) {
            this.authMetadata.setUserId(response.user.id);
            this.authMetadata.saveAccountAccess(response.user.id, this.roles(), rememberMe !== undefined);
        }
        if (response.user.language !== undefined && response.user.language.length > 0) {
            void this.localizationService.applyLanguagePreferenceAsync(response.user.language);
        }
        this.themeService.syncWithUserPreferences(response.user.theme, response.user.uiStyle, response.user.surfaceStyle);
        this.setEmailConfirmed(response.user.isEmailConfirmed);
        this.mustChangePasswordSignal.set(response.user.mustChangePassword === true);
        this.authMetadata.setMustChangePassword(response.user.mustChangePassword === true);
    }

    private initializeSessionMeasurements(user: User, signingIn: boolean): void {
        // A background refresh can race a pending profile save. Only seed units when entering a session.
        if (signingIn || this.session() === null) {
            this.measurements.setSystem(user.measurementSystem ?? 'metric');
        }
    }

    private async restoreSessionInternalAsync(): Promise<boolean> {
        if (this.recovery.pendingLogout() !== null) {
            if (this.browserSession.telegram) {
                await this.telegramWebApp.suppressAutomaticSignInAsync();
            }
            await this.retryPendingLogoutAsync();
            return false;
        }
        const href = this.browserWindow.getHref();
        if (href !== null) {
            const url = new URL(href);
            const fragments = new URLSearchParams(url.hash.replace(/^#/, ''));
            const code = fragments.get('impersonationCode') ?? url.searchParams.get('impersonationCode');
            if (code !== null) {
                url.searchParams.delete('impersonationCode');
                fragments.delete('impersonationCode');
                url.hash = fragments.toString();
                this.browserWindow.replaceCurrentUrl(url.pathname + url.search + url.hash);
                const version = this.sessionVersion;
                const response = await firstValueFrom(
                    this.sdk.client
                        .postAuthImpersonationExchange({
                            version: this.sdk.version,
                            exchangeImpersonationHttpRequest: { code },
                        })
                        .pipe(catchError((error: unknown) => fallbackApiError('impersonation exchange error', error, null))),
                );
                const context = response?.contextId ?? '';
                if (version !== this.sessionVersion || context.length === 0) {
                    return false;
                }
                this.browserSession.setContext(context);
            }
        }
        return firstValueFrom(this.refreshSession());
    }

    private clearSession(): void {
        this.sessionVersion++;
        this.measurements.setSystem('metric');
        this.sessionEvents.notifySessionEnded();
        this.passkeyOffer.clear();
        this.session.set(null);
        this.browserSession.sessionId.set(null);
        this.browserSession.setContext(null);
        this.emailConfirmedSignal.set(null);
        this.mustChangePasswordSignal.set(false);
        this.authMetadata.clearTabSession();
    }

    public invalidateLocalSession(redirectToAuth = true): void {
        this.sessionEvents.notifyLocalSessionInvalidating();
        this.clearSession();
        this.sessionEvents.notifyLocalSessionInvalidated();
        void this.navigateAfterSessionEndAsync(redirectToAuth);
    }

    private async navigateAfterSessionEndAsync(redirectToAuth: boolean): Promise<void> {
        await this.sessionEvents.runSessionEndNavigationAsync(async () =>
            redirectToAuth ? this.navigationService.navigateToAuthAsync('login') : this.navigationService.navigateToLandingAsync(),
        );
    }

    private roles(): readonly string[] {
        const current = this.session();
        return current?.roles !== undefined && current.roles.length > 0
            ? current.roles
            : this.jwtDecoder.extractRoles(current?.accessToken ?? '');
    }

    private hasRole(role: string): boolean {
        return this.roles().includes(role);
    }

    private getClientOrigin(): string | undefined {
        return this.browserWindow.getOrigin();
    }
}

type AdminSsoStartResponse = { code: string; expiresAtUtc: string };

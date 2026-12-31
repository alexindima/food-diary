import { HttpErrorResponse } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { catchError, concatMap, from, map, type Observable, of } from 'rxjs';

import { AuthService } from '../../../../../services/auth.service';
import type { PasskeyLogin, PasskeyOptions } from '../../../../../shared/auth/passkey.data';
import { LocalizationService } from '../../../../../shared/i18n/localization.service';
import { getRecordProperty, getStringProperty } from '../../../../../shared/lib/unknown-value.utils';
import { MarketingAttributionService } from '../../../../../shared/marketing/marketing-attribution.service';
import {
    type AuthResponse,
    type EmailCodeLogin,
    LoginRequest,
    type LoginRequestInput,
    PasswordResetRequest,
    RegisterRequest,
    RestoreAccountRequest,
} from '../../../models/auth.data';
import type { GoogleLoginRequest } from '../../../models/google-auth.data';

export type AuthLoginResult = 'success' | 'invalidCredentials' | 'accountDeleted' | 'rateLimited' | 'accountMismatch' | 'unknown';
export type AuthRegisterResult = 'success' | 'emailExists' | 'accountDeleted' | 'rateLimited' | 'unknown';
export type AuthEmailRequestResult = 'success' | 'rateLimited' | 'unknown';
export type GoogleLoginResult = 'success' | 'accountLinkRequired' | 'accountMismatch' | 'unknown';

@Service()
export class AuthFlowFacade {
    private readonly authService = inject(AuthService);
    private readonly marketingAttribution = inject(MarketingAttributionService);
    private readonly localizationService = inject(LocalizationService);

    public login(formValue: LoginRequestInput): Observable<AuthLoginResult> {
        return this.completeLogin(this.authService.login(new LoginRequest(formValue)));
    }

    public requestEmailLoginCode(email: string, existingAccountOnly = false): Observable<AuthEmailRequestResult> {
        const language = this.localizationService.getCurrentLanguage();
        return this.sendEmail(this.authService.requestEmailLoginCode(email, language, existingAccountOnly));
    }

    public loginWithEmailCode(request: EmailCodeLogin): Observable<AuthLoginResult> {
        return this.completeLogin(this.authService.loginWithEmailCode(request));
    }

    public getPasskeyLoginOptions(): Observable<PasskeyOptions> {
        return this.authService.getPasskeyLoginOptions();
    }

    public loginWithPasskey(request: PasskeyLogin): Observable<AuthLoginResult> {
        return this.completeLogin(this.authService.loginWithPasskey(request));
    }

    private completeLogin(login: Observable<AuthResponse>): Observable<AuthLoginResult> {
        return login.pipe(
            concatMap(response => this.prepareAuthenticatedLocalization(response)),
            map(() => 'success' as const),
            catchError((error: unknown) =>
                of(
                    error instanceof HttpErrorResponse && error.status === HTTP_STATUS.TooManyRequests
                        ? ('rateLimited' as const)
                        : this.mapLoginError(this.getApiErrorCode(error)),
                ),
            ),
        );
    }

    public restoreAccount(formValue: RestoreAccountRequest, rememberMe: boolean): Observable<boolean> {
        return this.authService.restoreAccount(new RestoreAccountRequest(formValue), rememberMe).pipe(
            concatMap(response => this.prepareAuthenticatedLocalization(response)),
            map(() => true),
            catchError(() => of(false)),
        );
    }

    public register(formValue: RegisterRequest): Observable<AuthRegisterResult> {
        return this.authService
            .register(
                new RegisterRequest({
                    email: formValue.email,
                    password: formValue.password,
                    language: this.localizationService.getCurrentLanguage(),
                    clientOrigin: formValue.clientOrigin,
                }),
            )
            .pipe(
                map(response => {
                    this.marketingAttribution.recordSignupCompleted();
                    return response;
                }),
                map(() => 'success' as const),
                catchError((error: unknown) =>
                    of(
                        error instanceof HttpErrorResponse && error.status === HTTP_STATUS.TooManyRequests
                            ? ('rateLimited' as const)
                            : this.mapRegisterError(this.getApiErrorCode(error)),
                    ),
                ),
            );
    }

    public loginWithGoogle(request: GoogleLoginRequest): Observable<GoogleLoginResult> {
        return this.authService.loginWithGoogle(request).pipe(
            concatMap(response => this.prepareAuthenticatedLocalization(response)),
            map(() => 'success' as const),
            catchError((error: unknown) => {
                const errorCode = this.getApiErrorCode(error);
                if (errorCode === 'Authentication.ReauthenticationAccountMismatch') {
                    return of('accountMismatch' as const);
                }
                const result: GoogleLoginResult =
                    errorCode === 'Authentication.GoogleAccountLinkRequired' ? 'accountLinkRequired' : 'unknown';
                return of(result);
            }),
        );
    }

    public linkGoogle(credential: string): Observable<boolean> {
        return this.authService.linkGoogle(credential).pipe(
            map(() => true),
            catchError(() => of(false)),
        );
    }

    public requestPasswordReset(formValue: PasswordResetRequest): Observable<AuthEmailRequestResult> {
        return this.sendEmail(this.authService.requestPasswordReset(new PasswordResetRequest(formValue)));
    }

    private sendEmail(request: Observable<void>): Observable<AuthEmailRequestResult> {
        return request.pipe(
            map(() => 'success' as const),
            catchError((error: unknown) =>
                of(
                    error instanceof HttpErrorResponse && error.status === HTTP_STATUS.TooManyRequests
                        ? ('rateLimited' as const)
                        : ('unknown' as const),
                ),
            ),
        );
    }

    private mapLoginError(errorCode?: string): AuthLoginResult {
        if (errorCode === 'Authentication.ReauthenticationAccountMismatch') {
            return 'accountMismatch';
        }
        if (
            errorCode === 'User.InvalidCredentials' ||
            errorCode === 'Authentication.InvalidCredentials' ||
            errorCode === 'Authentication.InvalidEmailLoginCode'
        ) {
            return 'invalidCredentials';
        }

        return errorCode === 'Authentication.AccountDeleted' ? 'accountDeleted' : 'unknown';
    }

    private mapRegisterError(errorCode?: string): AuthRegisterResult {
        if (errorCode === 'User.EmailAlreadyExists' || errorCode === 'Validation.Conflict') {
            return 'emailExists';
        }

        return errorCode === 'Authentication.AccountDeleted' ? 'accountDeleted' : 'unknown';
    }

    private getApiErrorCode(error: unknown): string | undefined {
        return getStringProperty(getRecordProperty(error, 'error'), 'error');
    }

    private prepareAuthenticatedLocalization(response: AuthResponse): Observable<void> {
        return from(this.prepareAuthenticatedLocalizationAsync(response));
    }

    private async prepareAuthenticatedLocalizationAsync(response: AuthResponse): Promise<void> {
        await this.localizationService.applyLanguagePreferenceAsync(response.user.language);
        await this.localizationService.loadApplicationTranslationsAsync();
    }
}

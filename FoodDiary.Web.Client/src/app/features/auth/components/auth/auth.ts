import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    Injector,
    input,
    linkedSignal,
    output,
    PLATFORM_ID,
    signal,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { focusFirstInvalidField } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiTabsComponent } from 'fd-ui-kit/tabs/fd-ui-tabs';
import { firstValueFrom, type Observable } from 'rxjs';

import { environment } from '../../../../../environments/environment';
import { AUTH_PASSWORD_RESET_COOLDOWN_SECONDS } from '../../../../config/runtime-ui.tokens';
import { AuthService } from '../../../../services/auth.service';
import { NavigationService } from '../../../../services/navigation.service';
import { FacebookAuthorizationService } from '../../../../shared/auth/facebook-authorization.service';
import type { PasskeyProof } from '../../../../shared/auth/passkey.data';
import { PasskeyBrowserService } from '../../../../shared/auth/passkey-browser.service';
import { translatedMessage } from '../../../../shared/i18n/translated-message';
import { getRecordProperty, getStringProperty } from '../../../../shared/lib/unknown-value.utils';
import type { UserId } from '../../../../shared/models/semantics/entity-id';
import { BrowserWindowService } from '../../../../shared/platform/browser-window.service';
import { PwaInstallService } from '../../../../shared/service-worker/pwa-install.service';
import type { EmailCodeLogin } from '../../models/auth.data';
import type { GoogleLoginRequest } from '../../models/google-auth.data';
import { FacebookEntryButtonComponent } from '../facebook-entry-button/facebook-entry-button';
import { TelegramEntryButtonComponent } from '../telegram-entry-button/telegram-entry-button';
import { AuthEmailCodeFormComponent } from './auth-email-code-form/auth-email-code-form';
import type { EmailCodeOptions, LoginFormValues } from './auth-lib/auth.types';
import { buildAdminSignInUrl, buildAdminUnauthorizedUrl, normalizeAdminReturnUrl } from './auth-lib/auth-admin-return-url.utils';
import { startSecondsCountdown } from './auth-lib/auth-countdown.utils';
import { AuthFlowFacade, type AuthLoginResult, type AuthRegisterResult } from './auth-lib/auth-flow.facade';
import { AUTH_TABS } from './auth-lib/auth-form.config';
import { AuthFormManager } from './auth-lib/auth-form.manager';
import { AuthGoogleManager } from './auth-lib/auth-google.manager';
import { AuthLoginFormComponent } from './auth-login-form/auth-login-form';
import { AuthPasswordResetFormComponent } from './auth-password-reset-form/auth-password-reset-form';
import { AuthRegisterFormComponent } from './auth-register-form/auth-register-form';

@Component({
    selector: 'fd-auth',
    imports: [
        TranslatePipe,
        FdUiTabsComponent,
        AuthEmailCodeFormComponent,
        AuthLoginFormComponent,
        AuthPasswordResetFormComponent,
        AuthRegisterFormComponent,
        FacebookEntryButtonComponent,
        TelegramEntryButtonComponent,
    ],
    templateUrl: './auth.html',
    styleUrl: './auth.scss',
    providers: [AuthGoogleManager],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthComponent {
    private readonly router = inject(Router, { optional: true });
    private readonly navigationService = inject(NavigationService);
    private readonly authService = inject(AuthService);
    private readonly translateService = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);
    private readonly document = inject(DOCUMENT);
    private readonly platformId = inject(PLATFORM_ID);
    private readonly dialogRef = inject(FdUiDialogRef<AuthComponent>, { optional: true });
    private readonly passwordResetCooldownSecondsDefault = inject(AUTH_PASSWORD_RESET_COOLDOWN_SECONDS);
    private readonly googleManager = inject(AuthGoogleManager);
    private readonly authFlowFacade = inject(AuthFlowFacade);
    private readonly facebook = inject(FacebookAuthorizationService);
    private readonly passkeyBrowser = inject(PasskeyBrowserService);
    private readonly browserWindow = inject(BrowserWindowService);
    private readonly pwa = inject(PwaInstallService);

    public readonly inlineSignIn = input(false);
    public readonly signedIn = output();
    public readonly hideTelegram = input(false);
    public readonly confirmationUserId = input<UserId | null>(null);
    public readonly initialMode = input<'login' | 'register'>('login');
    public readonly initialPasswordReset = input(false);
    public readonly initialReturnUrl = input<string | null>(null);
    public readonly initialAdminReturnUrl = input<string | null>(null);
    private readonly loginFormComponent = viewChild(AuthLoginFormComponent);
    private readonly registerFormComponent = viewChild(AuthRegisterFormComponent);
    private readonly isBrowser = isPlatformBrowser(this.platformId);
    private readonly formManager = new AuthFormManager({
        loginAsync: async (): Promise<void> => {
            await this.loginAsync();
        },
        requestPasswordResetAsync: async (): Promise<void> => {
            await this.requestPasswordResetAsync();
        },
        registerAsync: async (): Promise<void> => {
            await this.registerAsync();
        },
    });
    protected readonly showRememberMe = computed(() => !this.pwa.shouldRememberSession());
    private readonly supportsPasskeys = signal(false);
    protected readonly passkeysEnabled = computed(
        () => this.supportsPasskeys() && (this.initialAdminReturnUrl() ?? '').length === 0 && !this.googleLinkRequired(),
    );

    private readonly initialView = computed(() => ({
        mode: this.initialMode(),
        passwordReset: this.initialPasswordReset(),
        returnUrl: this.initialReturnUrl(),
        adminReturnUrl: this.initialAdminReturnUrl(),
    }));
    protected readonly authMode = linkedSignal(() => this.initialView().mode);

    protected readonly loginForm = this.formManager.loginForm;
    protected readonly registerForm = this.formManager.registerForm;
    protected readonly passwordResetForm = this.formManager.passwordResetForm;
    protected readonly loginModel = this.formManager.loginModel;
    protected readonly registerModel = this.formManager.registerModel;
    protected readonly passwordResetModel = this.formManager.passwordResetModel;
    private readonly globalErrorKey = signal<string | null>(null);
    protected readonly globalError = translatedMessage(this.translateService, this.globalErrorKey);
    protected readonly isSubmitting = signal<boolean>(false);
    protected readonly googleReady = this.googleManager.ready;
    protected readonly googleLinkRequired = signal(false);
    private readonly facebookConfigured = signal(false);
    protected readonly allowAlternativeSignIn = computed(
        () =>
            !this.inlineSignIn() &&
            !this.hideTelegram() &&
            this.confirmationUserId() === null &&
            (this.initialAdminReturnUrl() ?? '').length === 0 &&
            !this.googleLinkRequired(),
    );
    protected readonly facebookEnabled = computed(() => this.allowAlternativeSignIn() && this.facebookConfigured());
    protected readonly emailCode = signal<EmailCodeOptions | null>(null);
    protected readonly subtitle = computed(() => (this.authMode() === 'login' ? 'AUTH.LOGIN.SUBTITLE' : 'AUTH.REGISTER.SUBTITLE'));
    protected readonly showRestoreAction = signal<boolean>(false);
    protected readonly isRestoring = signal<boolean>(false);
    protected readonly showPasswordReset = linkedSignal(() => this.initialView().passwordReset);
    protected readonly isPasswordResetting = signal<boolean>(false);
    protected readonly passwordResetSent = signal<boolean>(false);
    protected readonly passwordResetCooldownSeconds = signal<number>(0);
    protected readonly loginFieldErrors = this.formManager.loginFieldErrors;
    protected readonly registerFieldErrors = this.formManager.registerFieldErrors;
    protected readonly passwordResetFieldErrors = this.formManager.passwordResetFieldErrors;
    protected readonly isLoginSubmitDisabled = computed(() => this.isSubmitting() || this.isRestoring());
    protected readonly loginSubmitLabelKey = computed(() => (this.isSubmitting() ? 'COMMON.LOADING' : 'AUTH.LOGIN.LOGIN'));
    private stopPasswordResetCooldown: (() => void) | null = null;
    private passwordResetViewVersion = 0;
    private authTabVersion = 0;
    protected readonly authTabs = AUTH_TABS;

    private authenticatedNavigation: Promise<void> | null = null;
    private pendingGoogleLinkCredential: string | null = null;
    private failedLoginValues: LoginFormValues | null = null;

    public constructor() {
        afterNextRender(() => {
            this.supportsPasskeys.set(this.passkeyBrowser.isSupported());
            if (this.allowAlternativeSignIn()) {
                this.facebook
                    .enabled()
                    .pipe(takeUntilDestroyed(this.destroyRef))
                    .subscribe(enabled => {
                        this.facebookConfigured.set(enabled);
                    });
            }
        });
        this.subscribeFormChanges();
        this.registerRenderingEffects();
        void this.googleManager.initializeAsync(credential => {
            this.onGoogleCredential(credential);
        });
    }

    private subscribeFormChanges(): void {
        effect(() => {
            if (!this.loginValuesMatch(this.failedLoginValues)) {
                this.clearGlobalError();
            }
        });
        effect(() => {
            this.registerModel();
            this.clearGlobalError();
        });
        effect(() => {
            this.passwordResetModel();
            this.clearGlobalError();
        });
    }

    private loginValuesMatch(expected: LoginFormValues | null): boolean {
        const current = this.loginModel();
        return current.email === expected?.email && current.password === expected.password && current.rememberMe === expected.rememberMe;
    }

    private registerRenderingEffects(): void {
        effect(() => {
            this.renderGoogleButton();
        });
        effect(() => {
            if ((this.initialAdminReturnUrl() ?? '').length === 0) {
                return;
            }

            if (!this.authService.isAuthenticated()) {
                return;
            }

            void this.completeAuthenticatedNavigationAsync();
        });
    }

    protected changeAuthMode(value: string): void {
        this.authMode.set(value === 'register' ? 'register' : 'login');
        this.emailCode.set(null);
        this.authTabVersion++;
        this.formManager.resetAll();
        this.pendingGoogleLinkCredential = null;
        this.googleLinkRequired.set(false);
        this.onPasswordResetClose();
    }

    protected openTelegram(): void {
        this.dialogRef?.close();
        void this.router?.navigate(['/auth/telegram'], { preserveFragment: true });
    }

    protected startFacebook(): void {
        if (!this.facebookEnabled() || this.isLoginSubmitDisabled()) {
            return;
        }
        this.clearGlobalError();
        this.isSubmitting.set(true);
        const rememberMe = this.authMode() === 'login' && this.loginModel().rememberMe;
        this.facebook
            .start({ rememberMe, returnUrl: this.initialReturnUrl() })
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: () => {
                    this.isSubmitting.set(false);
                },
                error: () => {
                    this.isSubmitting.set(false);
                    this.setGlobalError('AUTH.FACEBOOK.FAILED');
                },
            });
    }

    private async loginAsync(): Promise<void> {
        this.syncLoginNativeValues();

        if (this.loginForm().invalid() || this.isLoginSubmitDisabled()) {
            this.loginForm().markAsTouched();
            this.formManager.updateFieldErrors();
            return;
        }

        this.isSubmitting.set(true);

        const loginValues = this.loginModel();
        const tabVersion = this.authTabVersion;
        try {
            const result = await firstValueFrom(
                this.authFlowFacade.login({ ...loginValues, expectedUserId: this.confirmationUserId() ?? undefined }),
            );
            if (this.destroyRef.destroyed) {
                return;
            }
            if (result === 'success') {
                if (this.pendingGoogleLinkCredential !== null) {
                    await this.completeGoogleLinkAsync(this.pendingGoogleLinkCredential);
                    return;
                }
                await this.completeAuthenticatedNavigationAsync();
                this.closeDialogIfAny();
                return;
            }

            if (tabVersion === this.authTabVersion && this.loginValuesMatch(loginValues)) {
                this.failedLoginValues = loginValues;
                this.handleLoginResult(result);
            }
        } finally {
            this.isSubmitting.set(false);
        }
    }

    protected onLoginNativeInput(): void {
        this.syncLoginNativeValues();
    }

    protected onRestoreSubmit(): void {
        const previousLogin = this.loginModel();
        this.syncLoginNativeValues();
        if (this.loginModel() !== previousLogin) {
            this.clearGlobalError();
            return;
        }

        this.loginForm().markAsTouched();
        this.formManager.updateFieldErrors();
        if (this.loginForm().invalid() || this.isLoginSubmitDisabled()) {
            if (this.loginForm().invalid()) {
                focusFirstInvalidField(this.loginForm);
            }
            return;
        }

        if (!this.loginValuesMatch(this.failedLoginValues)) {
            this.clearGlobalError();
            return;
        }

        const login = this.loginModel();
        const tabVersion = this.authTabVersion;
        this.isRestoring.set(true);

        this.authFlowFacade.restoreAccount(login, login.rememberMe).subscribe(success => {
            this.handleRestoreResult(success, tabVersion);
        });
    }

    private handleRestoreResult(success: boolean, tabVersion: number): void {
        if (this.destroyRef.destroyed) {
            return;
        }
        if (success) {
            void this.completeAuthenticatedNavigationAndCloseAsync().finally(() => {
                if (!this.destroyRef.destroyed) {
                    this.isRestoring.set(false);
                }
            });
            return;
        }

        this.isRestoring.set(false);
        if (tabVersion === this.authTabVersion) {
            this.setGlobalError('AUTH.LOGIN.RESTORE_ERROR');
        }
    }

    private async registerAsync(): Promise<void> {
        if (this.registerForm().invalid() || this.isSubmitting()) {
            this.registerForm().markAsTouched();
            this.formManager.updateFieldErrors();
            return;
        }

        this.isSubmitting.set(true);

        const tabVersion = this.authTabVersion;
        const submitted = this.registerModel();
        try {
            const result = await firstValueFrom(this.authFlowFacade.register(submitted));
            if (this.destroyRef.destroyed) {
                return;
            }
            if (result === 'success') {
                await this.navigationService.navigateToEmailVerificationPendingAsync();
                this.closeDialogIfAny();
                return;
            }

            if (tabVersion === this.authTabVersion) {
                this.handleRegisterResult(result, submitted.email);
            }
        } finally {
            this.isSubmitting.set(false);
        }
    }

    private renderGoogleButton(): void {
        this.googleManager.renderButton(
            this.authMode(),
            this.loginFormComponent()?.googleButton()?.nativeElement,
            this.registerFormComponent()?.googleButton()?.nativeElement,
        );
    }

    protected openEmailCode(): void {
        if (!this.allowAlternativeSignIn() || this.isLoginSubmitDisabled()) {
            return;
        }
        this.syncLoginNativeValues();
        this.clearGlobalError();
        const login = this.loginModel();
        const registration = this.registerModel();
        this.emailCode.set({
            email: this.authMode() === 'login' ? login.email : registration.email,
            rememberMe: login.rememberMe,
            agreeTerms: this.authMode() === 'register' && registration.agreeTerms,
        });
    }

    protected closeEmailCode({ email, rememberMe, agreeTerms }: EmailCodeOptions): void {
        if (this.isLoginSubmitDisabled()) {
            return;
        }
        this.clearGlobalError();
        this.emailCode.set(null);
        if (this.authMode() === 'login') {
            this.loginForm().reset({ email, rememberMe, password: '' });
        } else {
            this.registerForm().reset({ email, agreeTerms, password: '' });
        }
    }

    protected onEmailCodeSubmit(proof: EmailCodeLogin): void {
        if (!this.allowAlternativeSignIn() || this.emailCode() === null || this.isLoginSubmitDisabled()) {
            return;
        }
        this.submitPasswordless(this.authFlowFacade.loginWithEmailCode(proof), 'email');
    }

    protected onPasskey(proof: PasskeyProof): void {
        if (!this.passkeysEnabled() || this.isLoginSubmitDisabled() || this.showPasswordReset() || this.authMode() !== 'login') {
            return;
        }
        const login = this.authFlowFacade.loginWithPasskey({
            ...proof,
            rememberMe: this.loginModel().rememberMe,
            expectedUserId: this.confirmationUserId() ?? undefined,
        });
        this.submitPasswordless(login, 'passkey');
    }

    private submitPasswordless(login: Observable<AuthLoginResult>, method: 'email' | 'passkey'): void {
        const tabVersion = this.authTabVersion;
        this.clearGlobalError();
        this.isSubmitting.set(true);
        login.subscribe(result => {
            if (this.destroyRef.destroyed) {
                return;
            }
            this.isSubmitting.set(false);
            if (result === 'success') {
                void this.completeAuthenticatedNavigationAndCloseAsync();
            } else if (tabVersion === this.authTabVersion) {
                if (result === 'rateLimited' || result === 'accountMismatch') {
                    this.handleLoginResult(result);
                } else if (method === 'passkey') {
                    this.setGlobalError('AUTH.PASSKEY.FAILED');
                } else {
                    this.setGlobalError(result === 'unknown' ? 'FORM_ERRORS.UNKNOWN' : 'AUTH.EMAIL_CODE.INVALID');
                }
            }
        });
    }

    private onGoogleCredential(credential: string): void {
        if (this.isSubmitting() || this.emailCode() !== null) {
            return;
        }
        this.isSubmitting.set(true);
        const tabVersion = this.authTabVersion;
        const request: GoogleLoginRequest = { credential, rememberMe: true, expectedUserId: this.confirmationUserId() ?? undefined };
        this.authFlowFacade.loginWithGoogle(request).subscribe(result => {
            if (this.destroyRef.destroyed) {
                return;
            }
            this.isSubmitting.set(false);
            if (result === 'success') {
                void this.completeAuthenticatedNavigationAndCloseAsync();
                return;
            }

            if (tabVersion !== this.authTabVersion) {
                return;
            }

            if (result === 'accountMismatch' || (result === 'accountLinkRequired' && this.confirmationUserId() !== null)) {
                this.setGlobalError('AUTH.CONFIRM.ACCOUNT_MISMATCH');
                return;
            }

            if (result === 'accountLinkRequired') {
                this.prepareGoogleLinkLogin(credential);
                return;
            }

            this.setGlobalError('FORM_ERRORS.UNKNOWN');
        });
    }

    private prepareGoogleLinkLogin(credential: string): void {
        const showLinkPrompt = (): void => {
            this.pendingGoogleLinkCredential = credential;
            this.googleLinkRequired.set(true);
            this.setGlobalError('AUTH.GOOGLE.LINK_REQUIRED_ACTION');
        };

        if (this.authMode() === 'login') {
            showLinkPrompt();
            return;
        }

        this.changeAuthMode('login');
        const tabVersion = this.authTabVersion;
        afterNextRender(
            () => {
                if (this.authTabVersion === tabVersion) {
                    showLinkPrompt();
                }
            },
            { injector: this.injector },
        );
    }

    private async completeGoogleLinkAsync(credential: string): Promise<void> {
        const linked = await firstValueFrom(this.authFlowFacade.linkGoogle(credential));
        if (this.destroyRef.destroyed) {
            return;
        }
        this.pendingGoogleLinkCredential = null;
        this.googleLinkRequired.set(false);
        await this.navigationService.navigateToProfileAsync({ googleLink: linked ? 'success' : 'failed' });
        this.closeDialogIfAny();
    }

    protected onPasswordResetOpen(): void {
        if (this.showPasswordReset()) {
            return;
        }
        this.syncLoginNativeValues();
        this.clearGlobalError();
        this.passwordResetForm().reset({
            email: this.loginModel().email,
        });
        this.passwordResetSent.set(false);
        this.showPasswordReset.set(true);
    }

    protected onPasswordResetClose(): void {
        this.passwordResetViewVersion++;
        this.showPasswordReset.set(false);
        this.passwordResetSent.set(false);
        this.clearGlobalError();
    }

    private async requestPasswordResetAsync(): Promise<void> {
        if (this.passwordResetCooldownSeconds() > 0) {
            return;
        }

        this.clearGlobalError();
        this.isPasswordResetting.set(true);

        const viewVersion = this.passwordResetViewVersion;
        const result = await firstValueFrom(this.authFlowFacade.requestPasswordReset(this.passwordResetModel()));
        if (this.destroyRef.destroyed) {
            return;
        }
        this.isPasswordResetting.set(false);
        const currentView = viewVersion === this.passwordResetViewVersion;
        if (result === 'success') {
            if (currentView) {
                this.passwordResetSent.set(true);
            }
            this.startPasswordResetCooldown();
            return;
        }

        if (currentView) {
            this.setGlobalError(result === 'rateLimited' ? 'FORM_ERRORS.RATE_LIMITED' : 'FORM_ERRORS.UNKNOWN');
        }
    }

    private startPasswordResetCooldown(seconds = this.passwordResetCooldownSecondsDefault): void {
        this.stopPasswordResetCooldown?.();
        this.stopPasswordResetCooldown = startSecondsCountdown(
            this.passwordResetCooldownSeconds,
            seconds,
            this.destroyRef,
            this.browserWindow,
        );
    }

    private closeDialogIfAny(): void {
        this.dialogRef?.close();
    }

    private async completeAuthenticatedNavigationAndCloseAsync(): Promise<void> {
        try {
            await this.completeAuthenticatedNavigationAsync();
            this.closeDialogIfAny();
        } catch {
            this.setGlobalError('FORM_ERRORS.UNKNOWN');
        }
    }

    private async completeAuthenticatedNavigationAsync(): Promise<void> {
        this.authenticatedNavigation ??= this.navigateAfterAuthenticationAsync().finally(() => {
            this.authenticatedNavigation = null;
        });
        return this.authenticatedNavigation;
    }

    private async navigateAfterAuthenticationAsync(): Promise<void> {
        if (this.authService.mustChangePassword()) {
            await this.navigationService.navigateToRequiredPasswordChangeAsync();
            this.closeDialogIfAny();
            return;
        }

        if (this.authService.requiresEmailVerification()) {
            await this.navigationService.navigateToEmailVerificationPendingAsync({ autoResend: true });
            return;
        }

        if (this.inlineSignIn()) {
            this.signedIn.emit();
            return;
        }

        const adminRedirectUrl = await this.tryBuildAdminRedirectUrlAsync();
        if (this.destroyRef.destroyed) {
            return;
        }
        if (adminRedirectUrl !== null) {
            this.document.location.assign(adminRedirectUrl);
            return;
        }

        await this.navigationService.navigateToReturnUrlAsync(this.initialReturnUrl());
    }

    private async tryBuildAdminRedirectUrlAsync(): Promise<string | null> {
        const adminReturnUrl = this.initialAdminReturnUrl();
        const adminAppUrl = environment.adminAppUrl ?? '';
        if (adminReturnUrl === null || !this.isBrowser || adminReturnUrl.length === 0 || adminAppUrl.length === 0) {
            return null;
        }

        const adminPath = normalizeAdminReturnUrl(adminReturnUrl, adminAppUrl);
        if (!this.authService.isAdmin()) {
            return buildAdminUnauthorizedUrl(adminPath, 'forbidden', adminAppUrl);
        }

        try {
            const adminUrl = new URL(adminPath, adminAppUrl);
            const response = await firstValueFrom(this.authService.startAdminSso());
            adminUrl.searchParams.delete('code');
            const fragment = new URLSearchParams(adminUrl.hash.slice(1));
            fragment.set('code', response.code);
            adminUrl.hash = fragment.toString();
            return adminUrl.toString();
        } catch (error: unknown) {
            if (getStringProperty(getRecordProperty(error, 'error'), 'error') === 'Authentication.ReauthenticationRequired') {
                return buildAdminSignInUrl(
                    new URL(adminAppUrl, this.document.location.origin),
                    adminPath,
                    this.authService.getUserId(),
                ).toString();
            }
            return buildAdminUnauthorizedUrl(adminPath, 'forbidden', adminAppUrl);
        }
    }

    private handleLoginResult(result: AuthLoginResult): void {
        if (result === 'accountMismatch') {
            this.setGlobalError('AUTH.CONFIRM.ACCOUNT_MISMATCH');
        } else if (result === 'invalidCredentials') {
            this.setGlobalError('FORM_ERRORS.INVALID_CREDENTIALS');
            this.showRestoreAction.set(false);
        } else if (result === 'rateLimited') {
            this.setGlobalError('FORM_ERRORS.RATE_LIMITED');
        } else if (result === 'accountDeleted') {
            this.setGlobalError('AUTH.LOGIN.ACCOUNT_DELETED');
            this.showRestoreAction.set(this.confirmationUserId() === null);
        } else {
            this.setGlobalError('FORM_ERRORS.UNKNOWN');
            this.showRestoreAction.set(false);
        }
    }

    private handleRegisterResult(result: AuthRegisterResult, submittedEmail: string): void {
        if (result === 'emailExists') {
            this.formManager.setRegisterEmailExistsError(submittedEmail);
        } else if (result === 'rateLimited') {
            this.setGlobalError('FORM_ERRORS.RATE_LIMITED');
        } else if (result === 'accountDeleted') {
            this.setGlobalError('AUTH.REGISTER.ACCOUNT_DELETED');
        } else {
            this.setGlobalError('FORM_ERRORS.UNKNOWN');
        }
    }

    private setGlobalError(errorKey: string): void {
        this.globalErrorKey.set(errorKey);
    }

    protected clearGlobalError(): void {
        this.failedLoginValues = null;
        this.globalErrorKey.set(null);
        this.showRestoreAction.set(false);
    }

    private syncLoginNativeValues(): void {
        const form = this.loginFormComponent();

        if (form === undefined) {
            return;
        }

        const { email, password } = form.readNativeCredentials();
        this.loginModel.update(value => (email === value.email && password === value.password ? value : { ...value, email, password }));
    }
}

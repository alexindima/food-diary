import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    type ElementRef,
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
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { focusFirstInvalidField } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { firstValueFrom, type Observable } from 'rxjs';

import { environment } from '../../../../../environments/environment';
import { AUTH_PASSWORD_RESET_COOLDOWN_SECONDS } from '../../../../config/runtime-ui.tokens';
import { AuthService } from '../../../../services/auth.service';
import { NavigationService } from '../../../../services/navigation.service';
import { BrowserSessionStateService } from '../../../../shared/auth/browser-session-state.service';
import { FacebookAuthorizationService } from '../../../../shared/auth/facebook-authorization.service';
import type { PasskeyProof } from '../../../../shared/auth/passkey.data';
import { PasskeyBrowserService } from '../../../../shared/auth/passkey-browser.service';
import { translatedMessage } from '../../../../shared/i18n/translated-message';
import { getRecordProperty, getStringProperty } from '../../../../shared/lib/unknown-value.utils';
import type { UserId } from '../../../../shared/models/semantics/entity-id';
import { BrowserWindowService } from '../../../../shared/platform/browser-window.service';
import { PendingEmailCodeService } from '../../lib/pending-email-code.service';
import { type QuickSignIn, SignInPreferenceService } from '../../lib/sign-in-preference.service';
import type { EmailCodeLogin } from '../../models/auth.data';
import type { GoogleLoginRequest } from '../../models/google-auth.data';
import { AuthBannerComponent } from '../auth-banner/auth-banner';
import { AuthEmailCodeFormComponent } from './auth-email-code-form/auth-email-code-form';
import { AuthLegalLinksComponent } from './auth-legal-links/auth-legal-links';
import type { LoginFormValues } from './auth-lib/auth.types';
import { buildAdminSignInUrl, buildAdminUnauthorizedUrl, normalizeAdminReturnUrl } from './auth-lib/auth-admin-return-url.utils';
import { startSecondsCountdown } from './auth-lib/auth-countdown.utils';
import { AuthFlowFacade, type AuthLoginResult } from './auth-lib/auth-flow.facade';
import { AuthFormManager } from './auth-lib/auth-form.manager';
import { AuthGoogleManager } from './auth-lib/auth-google.manager';
import { AuthLoginFormComponent } from './auth-login-form/auth-login-form';
import { AuthPasswordResetFormComponent } from './auth-password-reset-form/auth-password-reset-form';
import { AuthProvidersComponent } from './auth-providers/auth-providers';

@Component({
    selector: 'fd-auth',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiFormErrorComponent,
        AuthBannerComponent,
        AuthProvidersComponent,
        AuthLegalLinksComponent,
        AuthEmailCodeFormComponent,
        AuthLoginFormComponent,
        AuthPasswordResetFormComponent,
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
    private readonly preference = inject(SignInPreferenceService);
    private readonly pendingEmail = inject(PendingEmailCodeService);
    private readonly session = inject(BrowserSessionStateService);

    public readonly page = input(false);
    public readonly inlineSignIn = input(false);
    public readonly existingAccountSignIn = input(false);
    public readonly signedIn = output();
    public readonly hideTelegram = input(false);
    public readonly confirmationUserId = input<UserId | null>(null);
    public readonly initialMode = input<'login' | 'register'>('login');
    public readonly initialPasswordReset = input(false);
    public readonly initialReturnUrl = input<string | null>(null);
    public readonly initialAdminReturnUrl = input<string | null>(null);
    private readonly loginFormComponent = viewChild(AuthLoginFormComponent);
    private readonly entry = viewChild.required<ElementRef<HTMLElement>>('entry');
    private readonly codeForm = viewChild(AuthEmailCodeFormComponent);
    private readonly isBrowser = isPlatformBrowser(this.platformId);
    private readonly formManager = new AuthFormManager({
        loginAsync: async (): Promise<void> => {
            await this.loginAsync();
        },
        requestPasswordResetAsync: async (): Promise<void> => {
            await this.requestPasswordResetAsync();
        },
    });
    private readonly isAdminSignIn = computed(() => (this.initialAdminReturnUrl() ?? '').length > 0);
    private readonly supportsPasskeys = signal(false);
    protected readonly passkeysEnabled = computed(() => this.supportsPasskeys() && !this.isAdminSignIn());

    protected readonly loginForm = this.formManager.loginForm;
    protected readonly passwordResetForm = this.formManager.passwordResetForm;
    protected readonly loginModel = this.formManager.loginModel;
    protected readonly passwordResetModel = this.formManager.passwordResetModel;
    private readonly globalErrorKey = signal<string | null>(null);
    protected readonly globalError = translatedMessage(this.translateService, this.globalErrorKey);
    protected readonly isSubmitting = signal<boolean>(false);
    protected readonly googleReady = this.googleManager.ready;
    protected readonly googleBusy = this.googleManager.busy;
    protected readonly googleLoading = computed(() => this.googleBusy() || (this.googleReady() && this.googleManager.preparing()));
    protected readonly googleLinkRequired = signal(false);
    private readonly facebookConfigured = signal(false);
    protected readonly allowAlternativeSignIn = computed(
        () => !this.inlineSignIn() && !this.hideTelegram() && this.confirmationUserId() === null && !this.isAdminSignIn(),
    );
    protected readonly linking = computed(
        () => this.existingAccountSignIn() && this.inlineSignIn() && this.confirmationUserId() === null && !this.isAdminSignIn(),
    );
    protected readonly emailCodeEnabled = computed(() => this.allowAlternativeSignIn() || this.linking());
    private readonly recoveryOnly = signal(false);
    protected readonly existingOnly = computed(
        () => this.linking() || this.session.telegram || this.recoveryOnly() || this.googleLinkRequired(),
    );
    protected readonly facebookEnabled = computed(() => this.allowAlternativeSignIn() && this.facebookConfigured());
    private readonly lastMethod = signal<QuickSignIn | null>(null);
    protected readonly telegramAvailable = signal(false);
    protected readonly emailChosen = signal(false);
    protected readonly preferred = computed(() => {
        if (!this.allowAlternativeSignIn() || this.initialMode() !== 'login' || this.emailChosen() || this.googleLinkRequired()) {
            return null;
        }
        const method = this.lastMethod();
        const enabled = {
            google: this.googleReady(),
            facebook: this.facebookEnabled(),
            passkey: this.passkeysEnabled(),
            telegram: this.telegramAvailable(),
        };
        return method !== null && enabled[method] ? method : null;
    });
    private readonly passwordAddress = linkedSignal<string | null>(() => (this.linking() ? '' : null));
    private readonly passwordStep = computed(() => this.passwordAddress() !== null);
    protected readonly addressLocked = computed(() => Boolean(this.passwordAddress()));
    protected readonly showPassword = computed(() => !this.emailCodeEnabled() || this.passwordStep());
    protected readonly resumeCode = computed(() => this.codeForm()?.resume() ?? false);
    protected readonly codeSent = computed(() => this.codeForm()?.sent() ?? false);
    protected readonly showProviders = computed(
        () => !this.showPasswordReset() && !this.codeSent() && (!this.passwordStep() || this.linking()),
    );
    protected readonly quickEntry = computed(() => this.showProviders() && this.preferred() !== null);
    protected readonly showEmailForm = computed(() => !this.showPasswordReset() && !this.showPassword() && !this.quickEntry());
    protected readonly headingKey = computed(() => {
        if (this.showPasswordReset()) {
            return this.passwordResetSent() ? 'AUTH.ENTRY.CODE_TITLE' : 'AUTH.RESET.TITLE';
        }
        if (this.showPassword()) {
            return 'AUTH.ENTRY.PASSWORD_TITLE';
        }
        if (this.codeSent()) {
            return 'AUTH.ENTRY.CODE_TITLE';
        }
        if (this.googleLinkRequired()) {
            return 'AUTH.GOOGLE.LINK_REQUIRED_TITLE';
        }
        return this.quickEntry() ? 'AUTH.ENTRY.WELCOME' : 'AUTH.ENTRY.TITLE';
    });
    protected readonly showOtherMethods = computed(
        () => this.allowAlternativeSignIn() && !this.showPasswordReset() && (this.passwordStep() || this.codeSent()),
    );
    protected readonly providersDisabled = computed(() => this.isLoginSubmitDisabled() || (this.codeForm()?.sending() ?? false));
    protected readonly needsRegistrationNotice = computed(
        () => this.allowAlternativeSignIn() && !this.existingOnly() && !this.showPasswordReset() && !this.passwordStep(),
    );
    private readonly successReturnUrl = computed(() =>
        this.googleLinkRequired() && this.allowAlternativeSignIn() ? '/profile?section=security' : this.initialReturnUrl(),
    );
    protected readonly showRestoreAction = signal<boolean>(false);
    protected readonly isRestoring = signal<boolean>(false);
    protected readonly showPasswordReset = linkedSignal(() => this.initialPasswordReset());
    protected readonly isPasswordResetting = signal<boolean>(false);
    protected readonly passwordResetSent = signal<boolean>(false);
    protected readonly passwordResetCooldownSeconds = signal<number>(0);
    protected readonly loginFieldErrors = this.formManager.loginFieldErrors;
    protected readonly passwordResetFieldErrors = this.formManager.passwordResetFieldErrors;
    protected readonly isLoginSubmitDisabled = computed(() => this.isSubmitting() || this.isRestoring() || this.googleBusy());
    protected readonly loginSubmitLabelKey = computed(() => (this.isSubmitting() ? 'COMMON.LOADING' : 'AUTH.LOGIN.LOGIN'));
    private stopPasswordResetCooldown: (() => void) | null = null;
    private passwordResetViewVersion = 0;

    private authenticatedNavigation: Promise<void> | null = null;
    private failedLoginValues: LoginFormValues | null = null;

    public constructor() {
        afterNextRender(() => {
            this.supportsPasskeys.set(this.passkeyBrowser.isSupported());
            if (this.emailCodeEnabled() && !this.showPasswordReset()) {
                const pending = this.pendingEmail.read(this.linking());
                if (pending !== null && !this.emailChosen()) {
                    this.emailChosen.set(true);
                    this.passwordAddress.set(null);
                    this.recoveryOnly.set(pending.existingAccountOnly);
                    this.codeForm()?.restore(pending);
                }
            }
            if (this.allowAlternativeSignIn()) {
                this.lastMethod.set(this.preference.read());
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
        void this.googleManager.initializeAsync(
            credential => {
                this.onGoogleCredential(credential);
            },
            () => {
                this.setGlobalError('AUTH.GOOGLE.UNAVAILABLE');
            },
        );
    }

    private subscribeFormChanges(): void {
        effect(() => {
            if (!this.loginValuesMatch(this.failedLoginValues)) {
                this.clearGlobalError();
            }
        });
        effect(() => {
            this.passwordResetModel();
            this.clearGlobalError();
        });
    }

    private loginValuesMatch(expected: LoginFormValues | null): boolean {
        const current = this.loginModel();
        return current.email === expected?.email && current.password === expected.password;
    }

    private registerRenderingEffects(): void {
        effect(() => {
            if (!this.isAdminSignIn()) {
                return;
            }

            if (!this.authService.isAuthenticated()) {
                return;
            }

            void this.completeAuthenticatedNavigationAsync();
        });
    }

    protected openTelegram(): void {
        if (this.providersDisabled()) {
            return;
        }
        const returnUrl = this.successReturnUrl();
        this.dialogRef?.close();
        void this.router?.navigate(['/auth/telegram'], {
            preserveFragment: true,
            ...(returnUrl !== null && returnUrl.length > 0 ? { queryParams: { returnUrl } } : {}),
        });
    }

    protected startGoogle(): void {
        if (!this.googleReady() || this.providersDisabled() || !this.showProviders()) {
            return;
        }
        this.clearGlobalError();
        this.googleManager.start();
    }

    protected startFacebook(): void {
        if (!this.facebookEnabled() || this.providersDisabled()) {
            return;
        }
        this.clearGlobalError();
        this.isSubmitting.set(true);
        this.facebook
            .start({ rememberMe: true, returnUrl: this.successReturnUrl() })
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

    private preparePasswordAction(): boolean {
        if (!this.showPassword() || this.showPasswordReset() || this.isLoginSubmitDisabled()) {
            return false;
        }
        this.syncLoginNativeValues();
        // Password managers can silently replace the hidden username, even before the password input event.
        const selected = this.passwordAddress();
        if (this.addressLocked() && (this.loginModel().email !== selected || this.loginForm.email().invalid())) {
            this.changeEmail();
            return false;
        }
        return true;
    }

    private async loginAsync(): Promise<void> {
        if (!this.preparePasswordAction()) {
            return;
        }

        if (this.loginForm().invalid()) {
            this.loginForm().markAsTouched();
            this.formManager.updateFieldErrors();
            return;
        }

        this.isSubmitting.set(true);

        const loginValues = this.loginModel();
        try {
            const request = { ...loginValues, rememberMe: !this.isAdminSignIn(), expectedUserId: this.confirmationUserId() ?? undefined };
            const result = await firstValueFrom(this.authFlowFacade.login(request));
            if (this.destroyRef.destroyed) {
                return;
            }
            if (result === 'success') {
                this.rememberMethod('email');
                await this.completeAuthenticatedNavigationAsync();
                this.closeDialogIfAny();
                return;
            }

            if (this.loginValuesMatch(loginValues)) {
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
        if (!this.preparePasswordAction()) {
            return;
        }
        if (this.loginModel() !== previousLogin) {
            this.clearGlobalError();
            return;
        }

        this.loginForm().markAsTouched();
        this.formManager.updateFieldErrors();
        if (this.loginForm().invalid()) {
            focusFirstInvalidField(this.loginForm);
            return;
        }

        if (!this.loginValuesMatch(this.failedLoginValues)) {
            this.clearGlobalError();
            return;
        }

        const login = this.loginModel();
        this.isRestoring.set(true);

        this.authFlowFacade.restoreAccount(login, !this.isAdminSignIn()).subscribe(success => {
            this.handleRestoreResult(success);
        });
    }

    private handleRestoreResult(success: boolean): void {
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
        this.setGlobalError('AUTH.LOGIN.RESTORE_ERROR');
    }

    private rememberMethod(method: QuickSignIn | 'email'): void {
        this.pendingEmail.clear();
        if (this.allowAlternativeSignIn()) {
            this.preference.remember(method);
        }
    }

    protected chooseEmail(): void {
        if (this.providersDisabled()) {
            return;
        }
        this.emailChosen.set(true);
        this.clearGlobalError();
        this.codeForm()?.editAddress();
    }

    protected openPassword(email: string): void {
        if (!this.emailCodeEnabled() || this.providersDisabled()) {
            return;
        }
        this.clearGlobalError();
        this.loginForm().reset({ email, password: '' });
        this.passwordAddress.set(email);
        afterNextRender(() => this.loginFormComponent()?.focusCredentials(), { injector: this.injector });
    }

    protected changeEmail(focus: 'email' | 'methods' = 'email'): void {
        if (this.isLoginSubmitDisabled()) {
            return;
        }
        const email = this.loginModel().email;
        this.clearGlobalError();
        this.loginForm().reset({ email, password: '' });
        this.passwordAddress.set(null);
        this.emailChosen.set(focus === 'email');
        this.codeForm()?.editAddress(email, focus);
    }

    protected otherMethods(): void {
        if (this.quickEntry()) {
            this.openPassword('');
            return;
        }
        if (!this.showOtherMethods() || this.providersDisabled()) {
            return;
        }
        if (this.passwordStep()) {
            this.changeEmail('methods');
        } else {
            this.codeForm()?.editAddress(undefined, 'methods');
        }
        this.recoveryOnly.set(false);
        this.emailChosen.set(false);
        this.entry().nativeElement.focus();
    }

    protected requestCode(): void {
        if (!this.emailCodeEnabled() || !this.preparePasswordAction()) {
            return;
        }
        const email = this.loginModel().email;
        if (this.loginForm.email().invalid()) {
            this.changeEmail();
            return;
        }
        this.emailChosen.set(true);
        this.clearGlobalError();
        this.passwordAddress.set(null);
        this.loginForm().reset({ email, password: '' });
        this.codeForm()?.continueWithEmail(email);
    }

    protected onEmailCodeSubmit(proof: EmailCodeLogin): void {
        if (!this.emailCodeEnabled() || !this.showEmailForm() || !this.codeSent() || this.isLoginSubmitDisabled()) {
            return;
        }
        this.submitPasswordless(this.authFlowFacade.loginWithEmailCode(proof), 'email');
    }

    protected onPasskey(proof: PasskeyProof): void {
        if (!this.passkeysEnabled() || this.providersDisabled() || !this.showProviders()) {
            return;
        }
        const login = this.authFlowFacade.loginWithPasskey({
            ...proof,
            rememberMe: true,
            expectedUserId: this.confirmationUserId() ?? undefined,
        });
        this.submitPasswordless(login, 'passkey');
    }

    private submitPasswordless(login: Observable<AuthLoginResult>, method: 'email' | 'passkey'): void {
        this.clearGlobalError();
        this.isSubmitting.set(true);
        login.subscribe(result => {
            if (this.destroyRef.destroyed) {
                return;
            }
            this.isSubmitting.set(false);
            if (result === 'success') {
                this.rememberMethod(method);
                void this.completeAuthenticatedNavigationAndCloseAsync();
                return;
            }
            if (method === 'email') {
                this.codeForm()?.verificationFailed(result === 'unknown' || result === 'rateLimited');
            }
            if (result === 'rateLimited' || result === 'accountMismatch') {
                this.handleLoginResult(result);
            } else if (method === 'passkey') {
                this.setGlobalError('AUTH.PASSKEY.FAILED');
            } else {
                this.setGlobalError(result === 'unknown' ? 'AUTH.EMAIL_CODE.UNAVAILABLE' : 'AUTH.EMAIL_CODE.INVALID');
            }
        });
    }

    private onGoogleCredential(credential: string): void {
        if (this.providersDisabled() || !this.showProviders()) {
            return;
        }
        this.isSubmitting.set(true);
        const request: GoogleLoginRequest = {
            credential,
            ...(this.googleManager.usesAuthorizationCode() ? { authorizationCode: true } : {}),
            rememberMe: true,
            expectedUserId: this.confirmationUserId() ?? undefined,
        };
        this.authFlowFacade.loginWithGoogle(request).subscribe(result => {
            if (this.destroyRef.destroyed) {
                return;
            }
            this.isSubmitting.set(false);
            if (result === 'success') {
                this.rememberMethod('google');
                void this.completeAuthenticatedNavigationAndCloseAsync();
                return;
            }

            if (result === 'accountMismatch' || (result === 'accountLinkRequired' && this.confirmationUserId() !== null)) {
                this.setGlobalError('AUTH.CONFIRM.ACCOUNT_MISMATCH');
                return;
            }

            if (result === 'accountLinkRequired') {
                if (!this.allowAlternativeSignIn()) {
                    this.setGlobalError('AUTH.GOOGLE.LINK_REQUIRED_ACTION');
                    return;
                }
                this.clearGlobalError();
                this.googleLinkRequired.set(true);
                return;
            }

            this.setGlobalError('FORM_ERRORS.UNKNOWN');
        });
    }

    protected onPasswordResetOpen(): void {
        if (!this.preparePasswordAction()) {
            return;
        }
        this.clearGlobalError();
        this.passwordResetForm().reset({
            email: this.loginModel().email,
        });
        this.passwordResetSent.set(false);
        this.showPasswordReset.set(true);
    }

    protected onPasswordResetClose(): void {
        this.passwordResetViewVersion++;
        const email = this.passwordResetModel().email.trim();
        if (this.loginModel().email !== email) {
            this.codeForm()?.forgetChallenge();
        }
        this.loginForm().reset({ email, password: '' });
        if (this.emailCodeEnabled()) {
            this.passwordAddress.set(this.loginForm.email().valid() ? email : '');
            this.recoveryOnly.set(true);
        }
        this.showPasswordReset.set(false);
        this.passwordResetSent.set(false);
        this.clearGlobalError();
    }

    protected onPasswordResetEdit(): void {
        this.passwordResetSent.set(false);
        this.clearGlobalError();
    }

    protected onPasswordResetCode(email: string): void {
        if (!this.emailCodeEnabled() || !this.passwordResetSent() || this.isPasswordResetting()) {
            return;
        }
        this.onPasswordResetClose();
        this.emailChosen.set(true);
        this.passwordAddress.set(null);
        this.loginForm().reset({ email, password: '' });
        this.codeForm()?.continueWithEmail(email);
    }

    private async requestPasswordResetAsync(): Promise<void> {
        if (this.passwordResetCooldownSeconds() > 0) {
            return;
        }

        this.clearGlobalError();
        this.isPasswordResetting.set(true);

        const viewVersion = this.passwordResetViewVersion;
        const address = this.passwordResetModel().email;
        const result = await firstValueFrom(this.authFlowFacade.requestPasswordReset(this.passwordResetModel()));
        if (this.destroyRef.destroyed) {
            return;
        }
        this.isPasswordResetting.set(false);
        const currentView = viewVersion === this.passwordResetViewVersion && address === this.passwordResetModel().email;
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
        this.stopPasswordResetCooldown = startSecondsCountdown(this.passwordResetCooldownSeconds, seconds, this.destroyRef, {
            timer: this.browserWindow,
            document: this.document,
        });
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
            await this.navigationService.navigateToRequiredPasswordChangeAsync(this.successReturnUrl());
            this.closeDialogIfAny();
            return;
        }

        if (this.authService.requiresEmailVerification()) {
            await this.navigationService.navigateToEmailVerificationPendingAsync({ autoResend: true, returnUrl: this.successReturnUrl() });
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

        await this.navigationService.navigateToReturnUrlAsync(this.successReturnUrl());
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

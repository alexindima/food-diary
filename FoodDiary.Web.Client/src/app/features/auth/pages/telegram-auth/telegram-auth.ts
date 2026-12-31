import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { form, FormField, required } from '@angular/forms/signals';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSelectComponent } from 'fd-ui-kit/select/fd-ui-select';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom } from 'rxjs';

import { AuthService } from '../../../../services/auth.service';
import { NavigationService } from '../../../../services/navigation.service';
import { TelegramBackupEmailFlowService } from '../../../../shared/auth/telegram-backup-email-flow.service';
import { telegramMiniAppReturnUrl } from '../../../../shared/auth/telegram-mini-app-navigation';
import {
    telegramOAuthCallbackFromRoute,
    type TelegramOAuthCode,
    type TelegramOAuthState,
} from '../../../../shared/auth/telegram-oidc-values';
import { TelegramUnlinkFlowService } from '../../../../shared/auth/telegram-unlink-flow.service';
import { TelegramWebAppService } from '../../../../shared/auth/telegram-web-app.service';
import { LocalizationService } from '../../../../shared/i18n/localization.service';
import { profileFullName } from '../../../../shared/lib/profile-name';
import { UserFacade } from '../../../../shared/lib/user.facade';
import { BrowserWindowService } from '../../../../shared/platform/browser-window.service';
import { AuthComponent } from '../../components/auth/auth';
import { AuthBannerComponent } from '../../components/auth-banner/auth-banner';
import { PendingEmailCodeService } from '../../lib/pending-email-code.service';
import { SignInPreferenceService } from '../../lib/sign-in-preference.service';
import { TelegramAuthFacade } from '../../lib/telegram-auth.facade';
import { telegramTimeZoneOptions } from '../../lib/telegram-time-zone-options';

@Component({
    selector: 'fd-telegram-auth',
    imports: [
        FdUiFormDirective,
        TranslatePipe,
        FormField,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiInputComponent,
        FdUiSelectComponent,
        AuthComponent,
        AuthBannerComponent,
    ],
    templateUrl: './telegram-auth.html',
    styleUrl: './telegram-auth.scss',
    providers: [TelegramAuthFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TelegramAuthComponent {
    protected readonly facade = inject(TelegramAuthFacade);
    protected readonly auth = inject(AuthService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly users = inject(UserFacade);
    private readonly navigation = inject(NavigationService);
    private readonly locale = inject(LocalizationService);
    private readonly browser = inject(BrowserWindowService);
    private readonly route = inject(ActivatedRoute);
    private readonly backupEmailFlow = inject(TelegramBackupEmailFlowService);
    private readonly unlinkFlow = inject(TelegramUnlinkFlowService);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly telegram = inject(TelegramWebAppService);
    private readonly preference = inject(SignInPreferenceService);
    private readonly pendingEmail = inject(PendingEmailCodeService);

    public readonly returnUrl = input(null, {
        transform: (value: string | string[] | undefined) => telegramMiniAppReturnUrl((Array.isArray(value) ? value[0] : value) ?? null),
    });
    private readonly restoredDestination = signal<string | null>(null);
    protected readonly destination = computed(() => this.returnUrl() ?? this.restoredDestination());
    protected readonly ready = signal(false);
    protected readonly showExistingLogin = signal(false);
    protected readonly registrationModel = signal({ timeZoneId: 'UTC' });
    protected readonly timeZoneSearch = signal('');
    protected readonly timeZoneOptions = signal(telegramTimeZoneOptions('UTC', new Date()));
    protected readonly filteredTimeZoneOptions = computed(() => {
        const query = this.timeZoneSearch().trim().toLowerCase();
        const selected = this.registrationModel().timeZoneId;
        return this.timeZoneOptions().filter(option => option.value === selected || option.label.toLowerCase().includes(query));
    });
    protected readonly registrationForm = form(this.registrationModel, fields => {
        required(fields.timeZoneId);
    });
    protected readonly targetAccount = computed(() => {
        const user = this.users.user();
        if (user === null) {
            return null;
        }
        return profileFullName(user.firstName, user.lastName) ?? user.email;
    });
    protected readonly canLink = computed(() => this.auth.isAuthenticated() && this.users.user() !== null && !this.facade.busy());

    public constructor() {
        effect(() => {
            if (this.auth.isAuthenticated()) {
                this.showExistingLogin.set(false);
                void firstValueFrom(this.users.getInfo());
            }
        });
        afterNextRender(() => {
            void this.initializeAsync();
        });
    }

    protected begin(): void {
        void this.facade.beginAsync(this.auth.isAuthenticated(), this.destination());
    }

    protected openOtherSignIn(): void {
        void this.navigation.navigateToAuthAsync('login', this.destination() ?? undefined);
    }

    protected complete(action: 'login' | 'register' | 'link'): void {
        void this.completeAsync(action);
    }

    protected chooseExisting(): void {
        this.showExistingLogin.set(true);
    }

    protected backToChoice(): void {
        this.clearPendingLink();
        this.showExistingLogin.set(false);
    }

    protected restart(): void {
        this.backToChoice();
        this.facade.clearIntent();
    }

    private clearPendingLink(): void {
        if (this.pendingEmail.read(true) !== null) {
            this.pendingEmail.clear();
        }
    }

    private async initializeAsync(): Promise<void> {
        const timeZoneId = new Intl.DateTimeFormat().resolvedOptions().timeZone;
        this.registrationModel.set({ timeZoneId });
        this.timeZoneOptions.set(telegramTimeZoneOptions(this.registrationModel().timeZoneId, new Date()));
        const rawCode = this.route.snapshot.queryParamMap.get('code');
        const rawState = this.route.snapshot.queryParamMap.get('state');
        const { code, state } = telegramOAuthCallbackFromRoute(rawCode, rawState);
        const denied = this.route.snapshot.queryParamMap.has('error');
        const isCallback = code !== null || state !== null || denied;
        if (isCallback) {
            this.clearPendingLink();
            if (await this.handleCallbackAsync(code, state, denied)) {
                return;
            }
        } else {
            this.restoredDestination.set(this.facade.restoreIntent());
            const intent = this.facade.intent();
            if (intent === null || intent.nextAction === 'login' || this.auth.isAuthenticated()) {
                this.clearPendingLink();
            } else {
                this.showExistingLogin.set(this.pendingEmail.read(true) !== null);
            }
        }
        await this.facade.loadConfigurationAsync();
        try {
            if (!isCallback) {
                await this.signInMiniAppAsync();
            }
        } finally {
            this.ready.set(true);
        }
    }

    private clearCallbackUrl(): boolean {
        const callbackPath = '/auth/telegram';
        try {
            this.browser.replaceCurrentUrl(callbackPath);
            return this.browser.getPathname() === callbackPath && this.browser.getSearch() === '';
        } catch {
            return false;
        }
    }

    private async handleCallbackAsync(code: TelegramOAuthCode | null, state: TelegramOAuthState | null, denied: boolean): Promise<boolean> {
        if (!this.clearCallbackUrl()) {
            this.facade.reportCallbackFailure('verification');
            this.ready.set(true);
            return true;
        }
        const unlink = await this.unlinkFlow.handleCallbackAsync(code, state, denied);
        if (unlink === 'completed') {
            this.toast.success(this.translate.instant('USER_MANAGE.TELEGRAM_UNLINK_SUCCESS'));
            await this.auth.onLogoutAsync(true);
            return true;
        }
        if (unlink === 'failed' || (await this.backupEmailFlow.handleCallbackAsync(code, state, denied))) {
            if (!this.destroyRef.destroyed) {
                await this.navigation.navigateToProfileAsync();
            }
            return true;
        }
        this.restoredDestination.set(this.facade.takeRedirect(state));
        if (code !== null && state !== null && !denied) {
            await this.facade.exchangeAsync(code, state, this.restoredDestination());
        } else {
            this.facade.reportCallbackFailure('cancelled');
        }
        return false;
    }

    private async signInMiniAppAsync(): Promise<void> {
        // Stored tickets retain explicit choices; only a fresh server-verified login is automatic.
        if (
            this.facade.configuration()?.loginEnabled !== true ||
            this.facade.intent() !== null ||
            !(await this.telegram.claimAutomaticSignInAsync())
        ) {
            return;
        }
        if (this.auth.isAuthenticated()) {
            await this.navigateAfterAuthenticationAsync();
            return;
        }
        await this.facade.beginAsync(false, this.destination());
        if (this.facade.intent()?.nextAction === 'login') {
            await this.completeAsync('login');
        }
    }

    private async completeAsync(action: 'login' | 'register' | 'link'): Promise<void> {
        if (action === 'register' && this.registrationForm().invalid()) {
            this.registrationForm().markAsTouched();
            return;
        }
        if (!(await this.facade.completeAsync(action, this.locale.getCurrentLanguage(), this.registrationModel().timeZoneId))) {
            return;
        }
        if (action !== 'link') {
            this.preference.remember('telegram');
        }
        await this.navigateAfterAuthenticationAsync();
    }

    private async navigateAfterAuthenticationAsync(): Promise<void> {
        if (this.destroyRef.destroyed) {
            return;
        }

        const returnUrl = this.destination();
        if (this.auth.requiresEmailVerification()) {
            await this.navigation.navigateToEmailVerificationPendingAsync({ returnUrl });
        } else if (this.auth.mustChangePassword()) {
            await this.navigation.navigateToRequiredPasswordChangeAsync(returnUrl);
        } else if (returnUrl === null) {
            await this.navigation.navigateToHomeAsync();
        } else {
            await this.navigation.navigateToReturnUrlAsync(returnUrl);
        }
    }
}

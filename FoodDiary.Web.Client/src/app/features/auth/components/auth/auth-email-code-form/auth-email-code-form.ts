import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    DOCUMENT,
    inject,
    Injector,
    input,
    output,
    type Signal,
    signal,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { disabled, email, form, FormField, hidden, pattern, required, submit } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { firstValueFrom } from 'rxjs';

import { AUTH_EMAIL_RESEND_COOLDOWN_SECONDS } from '../../../../../config/runtime-ui.tokens';
import { translatedMessage } from '../../../../../shared/i18n/translated-message';
import { MS_PER_SECOND } from '../../../../../shared/lib/time.constants';
import { BrowserWindowService } from '../../../../../shared/platform/browser-window.service';
import { EMAIL_CODE_LIFETIME_MS, type PendingEmailCode, PendingEmailCodeService } from '../../../lib/pending-email-code.service';
import type { EmailCodeLogin } from '../../../models/auth.data';
import { AuthAddressComponent } from '../auth-address/auth-address';
import { AuthCodeInputComponent } from '../auth-code-input/auth-code-input';
import { refreshOnResume, startSecondsCountdown } from '../auth-lib/auth-countdown.utils';
import { AuthFlowFacade } from '../auth-lib/auth-flow.facade';

const CODE_FORMAT = /^\d{6}$/u;

@Component({
    selector: 'fd-auth-email-code-form',
    imports: [
        FormField,
        FdUiFormDirective,
        TranslatePipe,
        FdUiInputComponent,
        FdUiButtonComponent,
        AuthAddressComponent,
        AuthCodeInputComponent,
        FdUiFormErrorComponent,
    ],
    templateUrl: './auth-email-code-form.html',
    styleUrl: '../auth.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[hidden]': '!active()' },
})
export class AuthEmailCodeFormComponent {
    private readonly flow = inject(AuthFlowFacade);
    private readonly translate = inject(TranslateService);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);
    private readonly browser = inject(BrowserWindowService);
    private readonly document = inject(DOCUMENT);
    private readonly resendSeconds = inject(AUTH_EMAIL_RESEND_COOLDOWN_SECONDS);
    private readonly pending = inject(PendingEmailCodeService);
    public readonly restricted = input<Signal<boolean>>(signal(false));
    public readonly linking = input(false);
    protected readonly existingOnly = computed(() => this.restricted()());
    public readonly active = input.required<boolean>();
    public readonly passkeysEnabled = input.required<boolean>();
    public readonly linkRequired = input.required<boolean>();
    public readonly submitting = input.required<Signal<boolean>>();
    public readonly globalError = input.required<string | null>();
    public readonly edited = output();
    public readonly verify = output<EmailCodeLogin>();
    public readonly password = output<string>();
    private readonly codeInput = viewChild(AuthCodeInputComponent);

    private readonly field = viewChild(FdUiInputComponent);
    protected readonly addressSubmitted = signal(false);
    private readonly sendErrorKey = signal<string | null>(null);
    private readonly sendError = translatedMessage(this.translate, this.sendErrorKey);
    private readonly values = signal({ email: '', code: '' });
    private readonly challenge = signal<{ address: string; expiresAt: number } | null>(null);
    private expiry: number | null = null;
    private stopCountdown?: () => void;
    protected readonly error = computed(() => this.globalError() ?? this.sendError());
    // eslint-disable-next-line local/prefer-protected-template-members -- AuthComponent coordinates the challenge across email and password steps.
    public readonly sending = signal(false);
    protected readonly busy = computed(() => this.sending() || this.submitting()());
    // eslint-disable-next-line local/prefer-protected-template-members -- AuthComponent coordinates the challenge across email and password steps.
    public readonly sent = signal(false);
    protected readonly retryAvailable = signal(false);
    protected readonly remaining = signal(0);
    protected readonly address = computed(() => this.values().email.trim());
    private readonly resumableChallenge = computed(() => {
        const challenge = this.challenge();
        return challenge?.address === this.address().toLowerCase() ? challenge : null;
    });
    // eslint-disable-next-line local/prefer-protected-template-members -- The password step labels its code action using the pending challenge.
    public readonly resume = computed(() => this.resumableChallenge() !== null);
    private readonly submitFormAsync = async (): Promise<void> => {
        // The code step verifies edits directly. Enter must not repeat an attempt.
        if (this.busy() || this.sent()) {
            return;
        }
        this.prepareAddressSubmission();
        if (this.fields().invalid()) {
            this.fields().markAsTouched();
            this.focusField();
            return;
        }
        this.clearError();
        this.checkExpiry();
        const challenge = this.resumableChallenge();
        if (challenge !== null) {
            this.showCode(challenge.expiresAt);
        } else {
            await this.sendAsync();
        }
    };
    protected readonly fields = form(
        this.values,
        path => {
            disabled(path, { when: () => this.busy() });
            required(path.email);
            email(path.email);
            hidden(path.code, { when: () => !this.sent() });
            required(path.code, { message: 'AUTH.EMAIL_CODE.FORMAT' });
            pattern(path.code, CODE_FORMAT, { message: 'AUTH.EMAIL_CODE.FORMAT' });
        },
        { submission: { action: this.submitFormAsync, ignoreValidators: 'all' } },
    );

    public constructor() {
        const unsubscribe = refreshOnResume(this.document, () => {
            this.checkExpiry();
        });
        this.destroyRef.onDestroy(() => {
            unsubscribe();
            this.browser.clearTimeout(this.expiry);
        });
    }

    protected clearError(): void {
        this.sendErrorKey.set(null);
        this.edited.emit();
    }

    protected verifyCode(): void {
        this.checkExpiry();
        if (!this.active() || !this.sent() || this.busy()) {
            return;
        }
        this.retryAvailable.set(false);
        this.clearError();
        if (this.fields().valid()) {
            this.verify.emit({
                email: this.address(),
                code: this.values().code,
                rememberMe: true,
                ...(this.existingOnly() ? { existingAccountOnly: true } : {}),
            });
        }
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- AuthComponent reports the outcome of the code verification request.
    public verificationFailed(retryable: boolean): void {
        this.checkExpiry();
        if (!this.sent()) {
            return;
        }
        this.retryAvailable.set(retryable);
        if (!retryable) {
            this.fields.code().reset('');
        }
        this.focusField();
    }

    protected openPassword(): void {
        if (this.busy()) {
            return;
        }
        this.prepareAddressSubmission();
        if (this.address().length > 0 && this.fields.email().invalid()) {
            this.fields.email().markAsTouched();
            this.field()?.focus();
            return;
        }
        this.clearError();
        this.pending.clear();
        this.password.emit(this.address());
    }

    private prepareAddressSubmission(): void {
        this.addressSubmitted.set(true);
        const address = this.field()?.readNativeValue().trim();
        if (address !== undefined && address !== this.values().email) {
            this.fields.email().value.set(address);
        }
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- AuthComponent coordinates the challenge across email and password steps.
    public editAddress(address = this.address(), focus: 'email' | 'methods' = 'email'): void {
        if (this.busy()) {
            return;
        }
        this.pending.clear();
        this.clearError();
        this.sent.set(false);
        this.addressSubmitted.set(false);
        this.fields().reset({ email: address, code: '' });
        if (focus === 'email') {
            this.focusField();
        }
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- AuthComponent coordinates the challenge across email and password steps.
    public continueWithEmail(address: string): void {
        if (this.busy()) {
            return;
        }
        this.checkExpiry();
        const challenge = this.resumableChallenge();
        if (challenge !== null && this.sent() && this.address() === address) {
            this.showCode(challenge.expiresAt);
            return;
        }
        this.editAddress(address);
        void submit(this.fields);
    }

    protected async sendAsync(): Promise<void> {
        if (this.busy() || (this.resume() && this.remaining() > 0)) {
            return;
        }
        this.clearError();
        this.sending.set(true);
        const address = this.address();
        const request = this.existingOnly() ? this.flow.requestEmailLoginCode(address, true) : this.flow.requestEmailLoginCode(address);
        const result = await firstValueFrom(request.pipe(takeUntilDestroyed(this.destroyRef)), {
            defaultValue: null,
        });
        if (this.destroyRef.destroyed) {
            return;
        }
        this.sending.set(false);
        if (result !== 'success') {
            this.sendErrorKey.set(result === 'rateLimited' ? 'FORM_ERRORS.RATE_LIMITED' : 'FORM_ERRORS.UNKNOWN');
            return;
        }
        this.startChallenge({ address, sentAt: Date.now(), existingAccountOnly: this.existingOnly(), linking: this.linking() });
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- The parent restores the correct sign-in context before resuming.
    public restore(entry: PendingEmailCode): void {
        this.fields().reset({ email: entry.address, code: '' });
        this.startChallenge(entry, Math.max(0, Date.now() - entry.sentAt));
    }

    private startChallenge(entry: PendingEmailCode, elapsed = 0): void {
        const challenge = { address: entry.address.toLowerCase(), expiresAt: entry.sentAt + EMAIL_CODE_LIFETIME_MS };
        this.challenge.set(challenge);
        this.browser.clearTimeout(this.expiry);
        this.expiry = this.browser.setTimeout(() => {
            if (this.challenge() === challenge) {
                this.expireChallenge();
            }
        }, EMAIL_CODE_LIFETIME_MS - elapsed);
        this.stopCountdown?.();
        const remaining = Math.max(0, this.resendSeconds - Math.floor(elapsed / MS_PER_SECOND));
        this.stopCountdown = startSecondsCountdown(this.remaining, remaining, this.destroyRef, {
            timer: this.browser,
            document: this.document,
        });
        this.showCode(challenge.expiresAt);
    }

    private checkExpiry(): void {
        const current = this.challenge();
        if (current !== null && Date.now() >= current.expiresAt) {
            this.expireChallenge();
        }
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- The recovery form can replace the login address.
    public forgetChallenge(): void {
        this.pending.clear();
        this.browser.clearTimeout(this.expiry);
        this.expiry = null;
        this.challenge.set(null);
        this.stopCountdown?.();
        this.remaining.set(0);
        this.fields.code().reset('');
        this.retryAvailable.set(false);
        this.sent.set(false);
    }

    private expireChallenge(): void {
        const wasVisible = this.sent();
        this.forgetChallenge();
        if (!wasVisible) {
            return;
        }
        if (this.active() && !this.busy()) {
            this.edited.emit();
            this.sendErrorKey.set('AUTH.EMAIL_CODE.EXPIRED');
        }
    }

    private showCode(expiresAt: number): void {
        this.pending.save({
            address: this.address(),
            sentAt: expiresAt - EMAIL_CODE_LIFETIME_MS,
            existingAccountOnly: this.existingOnly(),
            linking: this.linking(),
        });
        this.retryAvailable.set(false);
        this.fields.code().reset('');
        this.sent.set(true);
        this.focusField();
    }

    private focusField(): void {
        afterNextRender(
            () => {
                if (this.sent()) {
                    this.codeInput()?.focus();
                } else {
                    this.field()?.focus();
                }
            },
            { injector: this.injector },
        );
    }
}

import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    inject,
    Injector,
    input,
    linkedSignal,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { disabled, email, form, FormField, hidden, pattern, required, validate } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCheckboxComponent } from 'fd-ui-kit/checkbox/fd-ui-checkbox';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { firstValueFrom } from 'rxjs';

import { localizedPublicPath } from '../../../../../config/public-site-paths';
import { AUTH_EMAIL_RESEND_COOLDOWN_SECONDS } from '../../../../../config/runtime-ui.tokens';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { translatedMessage } from '../../../../../shared/i18n/translated-message';
import { BrowserWindowService } from '../../../../../shared/platform/browser-window.service';
import type { EmailCodeLogin } from '../../../models/auth.data';
import type { EmailCodeOptions } from '../auth-lib/auth.types';
import { startSecondsCountdown } from '../auth-lib/auth-countdown.utils';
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
        FdUiCheckboxComponent,
        FdUiFormErrorComponent,
    ],
    templateUrl: './auth-email-code-form.html',
    styleUrl: '../auth.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthEmailCodeFormComponent {
    private readonly flow = inject(AuthFlowFacade);
    private readonly translate = inject(TranslateService);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);
    private readonly browser = inject(BrowserWindowService);
    private readonly resendSeconds = inject(AUTH_EMAIL_RESEND_COOLDOWN_SECONDS);
    private readonly language = injectCurrentLanguage();

    public readonly initial = input.required<EmailCodeOptions>();
    public readonly submitting = input.required<boolean>();
    public readonly globalError = input.required<string | null>();
    public readonly showRememberMe = input.required<boolean>();
    public readonly edited = output();
    public readonly verify = output<EmailCodeLogin>();
    public readonly back = output<EmailCodeOptions>();

    private readonly field = viewChild(FdUiInputComponent);
    private readonly sendErrorKey = signal<string | null>(null);
    private readonly sendError = translatedMessage(this.translate, this.sendErrorKey);
    private readonly values = linkedSignal(() => ({ ...this.initial(), code: '' }));
    private readonly lastAddress = signal('');
    private stopCountdown?: () => void;
    protected readonly privacyUrl = computed(() => localizedPublicPath('/privacy-policy', this.language() === 'ru' ? 'ru' : 'en'));
    protected readonly error = computed(() => this.sendError() ?? this.globalError());
    protected readonly sending = signal(false);
    protected readonly busy = computed(() => this.sending() || this.submitting());
    protected readonly sent = signal(false);
    protected readonly remaining = signal(0);
    protected readonly address = computed(() => this.values().email.trim());
    protected readonly resume = computed(() => this.remaining() > 0 && this.address().toLowerCase() === this.lastAddress());
    private readonly submitFormAsync = async (): Promise<void> => {
        if (this.busy() || this.fields().invalid()) {
            return;
        }
        this.clearError();
        if (this.sent()) {
            const { code, rememberMe } = this.values();
            this.verify.emit({ email: this.address(), code, rememberMe });
        } else if (this.resume()) {
            this.showCode();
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
            validate(path.agreeTerms, ({ value }) => (value() ? undefined : { kind: 'required' }));
            hidden(path.code, { when: () => !this.sent() });
            required(path.code, { message: 'AUTH.EMAIL_CODE.FORMAT' });
            pattern(path.code, CODE_FORMAT, { message: 'AUTH.EMAIL_CODE.FORMAT' });
        },
        { submission: { action: this.submitFormAsync } },
    );

    public constructor() {
        this.focusField();
    }

    protected clearError(): void {
        this.sendErrorKey.set(null);
        this.edited.emit();
    }

    protected close(): void {
        if (!this.busy()) {
            const { rememberMe, agreeTerms } = this.values();
            this.back.emit({ email: this.address(), rememberMe, agreeTerms });
        }
    }

    protected editAddress(): void {
        if (!this.busy()) {
            this.clearError();
            this.sent.set(false);
            this.fields.code().reset('');
            this.focusField();
        }
    }

    protected pasteCode(event: ClipboardEvent): void {
        const code = event.clipboardData?.getData('text/plain').replaceAll(/[\s-]/gu, '');
        if (code !== undefined && !this.busy() && CODE_FORMAT.test(code)) {
            event.preventDefault();
            this.clearError();
            this.fields.code().value.set(code);
        }
    }

    protected async sendAsync(): Promise<void> {
        if (this.busy() || this.resume()) {
            return;
        }
        this.clearError();
        this.sending.set(true);
        const address = this.address();
        const result = await firstValueFrom(this.flow.requestEmailLoginCode(address).pipe(takeUntilDestroyed(this.destroyRef)), {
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
        this.lastAddress.set(address.toLowerCase());
        this.stopCountdown?.();
        this.stopCountdown = startSecondsCountdown(this.remaining, this.resendSeconds, this.destroyRef, this.browser);
        this.showCode();
    }

    private showCode(): void {
        this.fields.code().reset('');
        this.sent.set(true);
        this.focusField();
    }

    private focusField(): void {
        afterNextRender(() => this.field()?.focus(), { injector: this.injector });
    }
}

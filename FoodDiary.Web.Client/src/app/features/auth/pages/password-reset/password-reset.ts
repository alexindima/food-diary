import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { form, FormField, maxLength, minLength, required, validate } from '@angular/forms/signals';
import { ActivatedRoute, type ParamMap } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import {
    FD_VALIDATION_ERRORS,
    FdUiFormErrorComponent,
    type FdValidationErrors,
    resolveSignalFormFieldError,
} from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { firstValueFrom } from 'rxjs';

import { AuthService } from '../../../../services/auth.service';
import { NavigationService } from '../../../../services/navigation.service';
import { AUTH_PASSWORD_MAX_LENGTH, AUTH_PASSWORD_MIN_LENGTH } from '../../../../shared/auth/auth.constants';
import { translatedMessage } from '../../../../shared/i18n/translated-message';
import { getNumberProperty } from '../../../../shared/lib/unknown-value.utils';
import { AuthBannerComponent } from '../../components/auth-banner/auth-banner';
import { AuthDialogComponent } from '../../dialogs/auth-dialog/auth-dialog';
import { createPasswordVisibility } from '../../lib/auth-password-visibility';
import { ConfirmPasswordResetRequest } from '../../models/auth.data';

type ResetCredentials = Pick<ConfirmPasswordResetRequest, 'userId' | 'token'>;
type ResetState = { kind: 'ready'; credentials: ResetCredentials } | { kind: 'invalid' } | { kind: 'saved' };
const HEADING_KEYS = {
    ready: 'AUTH.RESET.PASSWORD',
    invalid: 'AUTH.RESET.TITLE',
    saved: 'AUTH.RESET.SAVED',
} as const;
const ERROR_FIELDS = ['password', 'confirmPassword'] as const;
type ErrorField = (typeof ERROR_FIELDS)[number];
type FieldErrors = Record<ErrorField, string | null>;

@Component({
    selector: 'fd-password-reset',
    imports: [
        AuthBannerComponent,
        FormField,
        FdUiFormDirective,
        TranslatePipe,
        FdUiCardComponent,
        FdUiInputComponent,
        FdUiButtonComponent,
        FdUiFormErrorComponent,
    ],
    templateUrl: './password-reset.html',
    styleUrl: './password-reset.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PasswordResetComponent {
    private readonly route = inject(ActivatedRoute);
    private readonly document = inject(DOCUMENT);
    private readonly authService = inject(AuthService);
    private readonly navigationService = inject(NavigationService);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly translateService = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly validationErrors = inject<FdValidationErrors>(FD_VALIDATION_ERRORS, { optional: true });

    private readonly reset = signal<ResetState>({ kind: 'invalid' });
    protected readonly state = computed(() => this.reset().kind);
    protected readonly headingKey = computed(() => HEADING_KEYS[this.state()]);
    protected readonly passwordMaximumLength = AUTH_PASSWORD_MAX_LENGTH;
    protected readonly passwordVisibility = createPasswordVisibility();
    protected readonly confirmationVisibility = createPasswordVisibility('confirmation');
    protected readonly isSubmitting = signal(false);
    private readonly errorMessageKey = signal<string | null>(null);
    protected readonly errorMessage = translatedMessage(this.translateService, this.errorMessageKey);
    private readonly languageChange = toSignal(this.translateService.onLangChange);
    protected readonly fieldErrors = computed<FieldErrors>(() => {
        this.languageChange();
        this.formModel();

        return ERROR_FIELDS.reduce<FieldErrors>((errors, field) => {
            errors[field] = resolveSignalFormFieldError(this.form[field], this.validationErrors, this.translateService);
            return errors;
        }, this.createEmptyFieldErrors());
    });
    protected readonly formModel = signal<PasswordResetFormValues>({
        password: '',
        confirmPassword: '',
    });
    private readonly submitPasswordResetFormAsync = async (): Promise<void> => {
        await this.submitAsync();
    };
    protected readonly form = form(
        this.formModel,
        path => {
            required(path.password);
            minLength(path.password, AUTH_PASSWORD_MIN_LENGTH);
            maxLength(path.password, AUTH_PASSWORD_MAX_LENGTH);
            required(path.confirmPassword);
            maxLength(path.confirmPassword, AUTH_PASSWORD_MAX_LENGTH);
            validate(path.confirmPassword, ({ value }) => (value() === this.formModel().password ? undefined : { kind: 'matchField' }));
        },
        {
            submission: {
                action: this.submitPasswordResetFormAsync,
            },
        },
    );

    public constructor() {
        this.resolveResetCredentials();
    }

    protected onSubmit(): void {
        void this.submitAsync();
    }

    private async submitAsync(): Promise<void> {
        this.form().markAsTouched();
        const reset = this.reset();
        if (reset.kind !== 'ready' || this.form().invalid() || this.isSubmitting()) {
            return;
        }

        this.isSubmitting.set(true);
        this.errorMessageKey.set(null);

        const request = new ConfirmPasswordResetRequest({
            ...reset.credentials,
            newPassword: this.formModel().password,
        });

        try {
            await firstValueFrom(this.authService.confirmPasswordReset(request).pipe(takeUntilDestroyed(this.destroyRef)));
        } catch (error: unknown) {
            if (this.destroyRef.destroyed) {
                return;
            }
            this.isSubmitting.set(false);
            if (getNumberProperty(error, 'status') === HTTP_STATUS.Unauthorized) {
                this.reset.set({ kind: 'invalid' });
                this.formModel.set({ password: '', confirmPassword: '' });
                this.errorMessageKey.set('AUTH.RESET.INVALID');
            } else {
                this.errorMessageKey.set('AUTH.RESET.ERROR_GENERIC');
            }
            return;
        }

        this.reset.set({ kind: 'saved' });
        this.formModel.set({ password: '', confirmPassword: '' });
        this.isSubmitting.set(false);
        await this.openDiaryAsync();
    }

    protected async openDiaryAsync(): Promise<void> {
        if (this.state() !== 'saved' || this.isSubmitting() || this.destroyRef.destroyed) {
            return;
        }
        this.isSubmitting.set(true);
        this.errorMessageKey.set(null);
        try {
            await this.navigationService.navigateToHomeAsync();
        } catch {
            this.errorMessageKey.set('AUTH.RESET.HOME_UNAVAILABLE');
        } finally {
            this.isSubmitting.set(false);
        }
    }

    protected onBackToLogin(): void {
        void this.navigationService.navigateToAuthAsync('login');
    }

    protected requestNewLink(): void {
        this.dialogs.open(AuthDialogComponent, {
            preset: 'form',
            ariaLabel: this.translateService.instant('AUTH.DIALOG_TITLE'),
            data: { mode: 'login', requestPasswordReset: true },
        });
    }

    private createEmptyFieldErrors(): FieldErrors {
        return {
            password: null,
            confirmPassword: null,
        };
    }

    private resolveResetCredentials(): void {
        const fragmentParams = new URLSearchParams(this.document.location.hash.replace(/^#/, ''));
        const queryParams = this.route.snapshot.queryParamMap;
        const userId = fragmentParams.get('userId') ?? this.resolveLegacyUserId(queryParams);
        const token = fragmentParams.get('token') ?? queryParams.get('token');

        if (fragmentParams.has('token') || fragmentParams.has('userId')) {
            this.document.defaultView?.history.replaceState({}, '', this.document.location.pathname + this.document.location.search);
        }

        if (userId === null || token === null || userId.length === 0 || token.length === 0) {
            this.errorMessageKey.set('AUTH.RESET.INVALID');
            return;
        }
        this.reset.set({ kind: 'ready', credentials: { userId, token } });
    }

    private resolveLegacyUserId(queryParams: ParamMap): string | null {
        return queryParams.get('userId') ?? queryParams.get('user') ?? queryParams.get('id');
    }
}

type PasswordResetFormValues = {
    password: string;
    confirmPassword: string;
};

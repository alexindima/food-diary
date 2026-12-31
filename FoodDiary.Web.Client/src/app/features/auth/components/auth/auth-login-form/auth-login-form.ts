import { ChangeDetectionStrategy, Component, computed, input, output, signal, viewChild } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';

import { AUTH_PASSWORD_MAX_LENGTH } from '../../../../../shared/auth/auth.constants';
import { AuthAddressComponent } from '../auth-address/auth-address';
import type { LoginFieldErrors, LoginFormValues } from '../auth-lib/auth.types';

@Component({
    selector: 'fd-auth-login-form',
    imports: [
        FormField,
        FdUiFormDirective,
        TranslatePipe,
        FdUiInputComponent,
        FdUiButtonComponent,
        FdUiFormErrorComponent,
        AuthAddressComponent,
    ],
    templateUrl: './auth-login-form.html',
    styleUrl: '../auth.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthLoginFormComponent {
    public readonly passkeysEnabled = input(false);
    public readonly emailCodeEnabled = input(false);
    public readonly addressLocked = input(true);
    protected readonly useAddress = computed(() => this.emailCodeEnabled() && this.addressLocked());
    public readonly emailCodeOpen = output();
    public readonly resumeCode = input(false);
    public readonly changeEmail = output();
    public readonly form = input.required<FieldTree<LoginFormValues>>();
    public readonly errors = input.required<LoginFieldErrors>();
    public readonly globalError = input.required<string | null>();
    public readonly isSubmitting = input.required<boolean>();
    public readonly isRestoring = input.required<boolean>();
    public readonly showRestoreAction = input.required<boolean>();
    public readonly loginSubmitLabelKey = input.required<string>();
    public readonly isSubmitDisabled = input.required<boolean>();

    public readonly loginNativeInput = output();
    public readonly passwordResetOpen = output();
    public readonly restoreSubmit = output();

    private readonly loginEmail = viewChild.required<FdUiInputComponent>('loginEmail');
    private readonly loginPassword = viewChild.required<FdUiInputComponent>('loginPassword');

    protected readonly isPasswordVisible = signal(false);
    protected readonly passwordMaximumLength = AUTH_PASSWORD_MAX_LENGTH;
    protected readonly passwordInputType = computed<'password' | 'text'>(() => (this.isPasswordVisible() ? 'text' : 'password'));
    protected readonly passwordToggleIcon = computed(() => (this.isPasswordVisible() ? 'visibility_off' : 'visibility'));
    protected readonly passwordToggleLabelKey = computed(() =>
        this.isPasswordVisible() ? 'AUTH.LOGIN.HIDE_PASSWORD' : 'AUTH.LOGIN.SHOW_PASSWORD',
    );

    // eslint-disable-next-line local/prefer-protected-template-members -- Auth reads the rendered credentials as one snapshot.
    public readNativeCredentials(): Pick<LoginFormValues, 'email' | 'password'> {
        return { email: this.loginEmail().readNativeValue(), password: this.loginPassword().readNativeValue() };
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- The parent transfers focus when switching from the email step.
    public focusCredentials(): void {
        (this.useAddress() ? this.loginPassword() : this.loginEmail()).focus();
    }

    protected togglePasswordVisibility(): void {
        this.isPasswordVisible.update(isVisible => !isVisible);
    }
}

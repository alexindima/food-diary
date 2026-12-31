import { afterNextRender, ChangeDetectionStrategy, Component, computed, inject, Injector, input, output, viewChild } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';

import { AuthAddressComponent } from '../auth-address/auth-address';
import type { PasswordResetFieldErrors, PasswordResetFormValues } from '../auth-lib/auth.types';

@Component({
    selector: 'fd-auth-password-reset-form',
    imports: [
        AuthAddressComponent,
        FormField,
        FdUiFormDirective,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiFormErrorComponent,
        FdUiInputComponent,
    ],
    templateUrl: './auth-password-reset-form.html',
    styleUrl: '../auth.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthPasswordResetFormComponent {
    private readonly injector = inject(Injector);
    private readonly emailInput = viewChild(FdUiInputComponent);

    public readonly form = input.required<FieldTree<PasswordResetFormValues>>();
    public readonly errors = input.required<PasswordResetFieldErrors>();
    public readonly globalError = input.required<string | null>();
    public readonly isPasswordResetting = input.required<boolean>();
    public readonly passwordResetSent = input.required<boolean>();
    public readonly passwordResetCooldownSeconds = input.required<number>();
    public readonly emailCodeEnabled = input(false);

    public readonly passwordResetClose = output();
    public readonly passwordResetEdit = output();
    public readonly passwordResetCode = output<string>();

    protected readonly coolingDown = computed(() => this.passwordResetCooldownSeconds() > 0);
    protected readonly showCode = computed(() => this.passwordResetSent() && this.emailCodeEnabled());
    protected readonly canSend = computed(() => !this.isPasswordResetting() && !this.coolingDown());
    protected readonly hideSend = computed(() => this.passwordResetSent() && this.coolingDown());
    protected readonly sendLabelKey = computed(() => (this.passwordResetSent() ? 'AUTH.RESET.REQUEST_NEW_LINK' : 'AUTH.RESET.SEND'));

    protected editAddress(): void {
        this.passwordResetEdit.emit();
        afterNextRender(() => this.emailInput()?.focus(), { injector: this.injector });
    }
}

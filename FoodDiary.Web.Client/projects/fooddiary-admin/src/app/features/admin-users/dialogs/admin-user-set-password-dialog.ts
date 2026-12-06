import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { disabled, form, FormField, FormRoot, maxLengthError, minLengthError, required, validate } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { firstValueFrom } from 'rxjs';

import { AdminUsersFacade } from '../lib/admin-users.facade';
import type { AdminUser } from '../models/admin-user.models';

type AdminUserSetPasswordFormModel = {
    newPassword: string;
    confirmPassword: string;
};

const PASSWORD_MIN_LENGTH = 6;
const PASSWORD_MAX_LENGTH = 256;

@Component({
    selector: 'fd-admin-user-set-password-dialog',
    imports: [TranslatePipe, FormField, FormRoot, FdUiButtonComponent, FdUiDialogComponent, FdUiDialogFooterDirective, FdUiInputComponent],
    templateUrl: './admin-user-set-password-dialog.html',
    styleUrl: './admin-user-set-password-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminUserSetPasswordDialogComponent {
    private readonly dialogRef = inject<FdUiDialogRef<AdminUserSetPasswordDialogComponent, boolean>>(FdUiDialogRef);
    private readonly user = inject<AdminUser>(FD_UI_DIALOG_DATA);
    private readonly usersService = inject(AdminUsersFacade);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly targetEmail = this.user.email;
    protected readonly isSubmitting = signal(false);
    protected readonly submitError = signal<string | null>(null);
    protected readonly formModel = signal<AdminUserSetPasswordFormModel>({
        newPassword: '',
        confirmPassword: '',
    });
    private readonly submitSetPasswordFormAsync = async (): Promise<void> => {
        await this.submitAsync();
    };
    protected readonly form = form(
        this.formModel,
        path => {
            disabled(path, { when: () => this.isSubmitting() });
            required(path.newPassword);
            validate(path.newPassword, ({ value }) => {
                const length = value().trim().length;
                if (length < PASSWORD_MIN_LENGTH) {
                    return minLengthError(PASSWORD_MIN_LENGTH);
                }
                return length > PASSWORD_MAX_LENGTH ? maxLengthError(PASSWORD_MAX_LENGTH) : undefined;
            });
            required(path.confirmPassword);
            validate(path.confirmPassword, ({ value }) => (value() === this.formModel().newPassword ? undefined : { kind: 'matchField' }));
        },
        {
            submission: {
                action: this.submitSetPasswordFormAsync,
            },
        },
    );

    protected readonly newPasswordError = computed(() => this.resolveNewPasswordError());
    protected readonly confirmPasswordError = computed(() => {
        const field = this.form.confirmPassword();
        if (!field.touched() && !field.dirty()) {
            return null;
        }

        const errors = field.errors();
        if (errors.some(error => error.kind === 'required')) {
            return 'ADMIN_USER.PASSWORD.CONFIRM_REQUIRED';
        }

        if (errors.some(error => error.kind === 'matchField')) {
            return 'ADMIN_USER.PASSWORD.MISMATCH';
        }

        return null;
    });
    protected readonly submitLabel = computed(() => (this.isSubmitting() ? 'ADMIN_COMMON.SAVING' : 'ADMIN_USER.SET_PASSWORD'));

    protected close(): void {
        if (this.isSubmitting()) {
            return;
        }

        this.dialogRef.close(false);
    }

    protected submit(): void {
        void this.submitAsync();
    }

    private async submitAsync(): Promise<void> {
        this.submitError.set(null);
        this.form().markAsTouched();
        if (this.form().invalid() || this.isSubmitting()) {
            return;
        }

        this.isSubmitting.set(true);
        try {
            await firstValueFrom(
                this.usersService
                    .setPassword(this.user.id, { newPassword: this.formModel().newPassword.trim() })
                    .pipe(takeUntilDestroyed(this.destroyRef)),
            );
            this.dialogRef.close(true);
        } catch {
            this.submitError.set('ADMIN_USER.PASSWORD.ERROR');
            this.isSubmitting.set(false);
        }
    }

    private resolveNewPasswordError(): string | null {
        const field = this.form.newPassword();
        if (!field.touched() && !field.dirty()) {
            return null;
        }

        const errors = field.errors();
        if (errors.some(error => error.kind === 'required')) {
            return 'ADMIN_USER.PASSWORD.REQUIRED';
        }

        if (errors.some(error => error.kind === 'minLength')) {
            return 'ADMIN_USER.PASSWORD.TOO_SHORT';
        }

        return null;
    }
}

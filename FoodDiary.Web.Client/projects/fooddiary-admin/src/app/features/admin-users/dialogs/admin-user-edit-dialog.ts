import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { disabled, form, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCheckboxComponent, FdUiSelectComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';

import { AdminUsersFacade } from '../lib/admin-users.facade';
import type { AdminUser, AdminUserUpdate } from '../models/admin-user.models';

type AdminUserFormModel = {
    isActive: boolean;
    isEmailConfirmed: boolean;
    roles: string[];
    language: 'en' | 'ru';
};

@Component({
    selector: 'fd-admin-user-edit-dialog',
    imports: [
        FdUiSelectComponent,
        FdUiCheckboxComponent,
        FormField,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
    ],
    templateUrl: './admin-user-edit-dialog.html',
    styleUrl: './admin-user-edit-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminUserEditDialogComponent {
    private readonly destroyRef = inject(DestroyRef);
    private readonly dialogRef = inject<FdUiDialogRef<AdminUserEditDialogComponent, boolean>>(FdUiDialogRef);
    private readonly data = inject<AdminUser>(FD_UI_DIALOG_DATA);
    private readonly usersService = inject(AdminUsersFacade);

    protected readonly roles = ['Admin', 'Premium', 'Support', 'Dietologist'];
    protected readonly isSaving = signal(false);
    protected readonly saveFailed = signal(false);
    protected readonly formModel = signal<AdminUserFormModel>({
        isActive: this.data.isActive,
        isEmailConfirmed: this.data.isEmailConfirmed,
        roles: this.data.roles,
        language: this.normalizeLanguage(this.data.language) ?? 'en',
    });
    protected readonly form = form(this.formModel, path => {
        disabled(path, { when: () => this.isSaving() });
    });

    protected readonly user = this.data;

    protected close(): void {
        if (!this.isSaving()) {
            this.dialogRef.close(false);
        }
    }

    protected save(): void {
        if (this.isSaving()) {
            return;
        }

        const payload = this.buildUpdate(this.formModel());
        if (Object.keys(payload).length === 0) {
            this.dialogRef.close(false);
            return;
        }

        this.isSaving.set(true);
        this.saveFailed.set(false);
        this.usersService
            .updateUser(this.user.id, payload)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: () => {
                    this.dialogRef.close(true);
                },
                error: () => {
                    this.isSaving.set(false);
                    this.saveFailed.set(true);
                },
            });
    }

    protected toggleRole(role: string): void {
        if (this.isSaving()) {
            return;
        }
        const current = this.formModel().roles;
        const hasRole = current.includes(role);
        const next = hasRole ? current.filter(item => item !== role) : [...current, role];
        this.formModel.update(value => ({ ...value, roles: next }));
    }

    private buildUpdate(value: AdminUserFormModel): AdminUserUpdate {
        const payload: AdminUserUpdate = {};
        if (value.isActive !== this.user.isActive) {
            payload.isActive = value.isActive;
        }
        if (value.isEmailConfirmed !== this.user.isEmailConfirmed) {
            payload.isEmailConfirmed = value.isEmailConfirmed;
        }
        if (value.roles.length !== this.user.roles.length || value.roles.some(role => !this.user.roles.includes(role))) {
            payload.roles = value.roles;
        }
        const currentLanguage = this.normalizeLanguage(this.user.language) ?? 'en';
        if (value.language !== currentLanguage) {
            payload.language = value.language;
        }
        return payload;
    }

    private normalizeLanguage(value: string | null | undefined): 'en' | 'ru' | null {
        if (value === null || value === undefined || value.trim().length === 0) {
            return null;
        }

        const normalized = value.trim().toLowerCase();
        if (normalized === 'en' || normalized.startsWith('en-')) {
            return 'en';
        }

        if (normalized === 'ru' || normalized.startsWith('ru-')) {
            return 'ru';
        }

        return null;
    }
}

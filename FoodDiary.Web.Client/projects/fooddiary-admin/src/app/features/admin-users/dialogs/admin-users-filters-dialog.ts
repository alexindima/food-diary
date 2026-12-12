import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FD_UI_DIALOG_DATA,
    FdUiButtonComponent,
    FdUiCheckboxComponent,
    fdUiCoerceInputTextValue,
    FdUiDateInputComponent,
    FdUiDialogComponent,
    FdUiDialogFooterDirective,
    FdUiDialogRef,
    FdUiInputComponent,
    type FdUiInputValue,
    FdUiSelectComponent,
} from 'fd-ui-kit';

import { adminPeriodInputDate } from '../../../shared/period/admin-period';
import {
    ADMIN_USERS_STATUS_LABELS,
    type AdminUsersAdvancedFilters,
    adminUserStatus,
    DEFAULT_ADMIN_USERS_FILTERS,
} from '../models/admin-users-filters';

@Component({
    selector: 'fd-admin-users-filters-dialog',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCheckboxComponent,
        FdUiDateInputComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiInputComponent,
        FdUiSelectComponent,
    ],
    templateUrl: './admin-users-filters-dialog.html',
    styleUrl: './admin-users-filters-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminUsersFiltersDialogComponent {
    private readonly dialogRef = inject<FdUiDialogRef<AdminUsersFiltersDialogComponent, AdminUsersAdvancedFilters>>(FdUiDialogRef);
    protected readonly draft = signal(inject<AdminUsersAdvancedFilters>(FD_UI_DIALOG_DATA));
    protected readonly statusLabels = ADMIN_USERS_STATUS_LABELS;
    protected readonly invalidRange = computed(() => {
        const { lastActiveFrom, lastActiveTo } = this.draft();
        return lastActiveFrom !== '' && lastActiveTo !== '' && lastActiveFrom > lastActiveTo;
    });

    protected update(change: Partial<AdminUsersAdvancedFilters>): void {
        this.draft.update(draft => ({ ...draft, ...change }));
    }

    protected setStatus(value: string | null): void {
        this.update({ status: adminUserStatus(value) });
    }

    protected setRole(value: FdUiInputValue): void {
        this.update({ role: fdUiCoerceInputTextValue(value) });
    }

    protected setActivityDate(field: 'lastActiveFrom' | 'lastActiveTo', value: string | Date | null): void {
        this.update({ [field]: adminPeriodInputDate(value) ?? '' });
    }

    protected reset(): void {
        this.draft.set(DEFAULT_ADMIN_USERS_FILTERS);
    }

    protected cancel(): void {
        this.dialogRef.close();
    }

    protected apply(): void {
        if (!this.invalidRange()) {
            this.dialogRef.close(this.draft());
        }
    }
}

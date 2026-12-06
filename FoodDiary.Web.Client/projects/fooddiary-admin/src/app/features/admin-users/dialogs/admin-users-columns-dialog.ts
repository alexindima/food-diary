import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCheckboxComponent } from 'fd-ui-kit';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';

import {
    ADMIN_USERS_COLUMNS,
    type AdminUsersColumnId,
    type AdminUsersColumnSetting,
    DEFAULT_ADMIN_USERS_COLUMNS,
} from '../models/admin-users-table.models';

@Component({
    selector: 'fd-admin-users-columns-dialog',
    imports: [FdUiButtonComponent, FdUiCheckboxComponent, FdUiDialogComponent, FdUiDialogFooterDirective, TranslatePipe],
    templateUrl: './admin-users-columns-dialog.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminUsersColumnsDialogComponent {
    private readonly dialogRef = inject<FdUiDialogRef<AdminUsersColumnsDialogComponent, readonly AdminUsersColumnSetting[]>>(FdUiDialogRef);
    protected readonly columns = signal(inject<readonly AdminUsersColumnSetting[]>(FD_UI_DIALOG_DATA));
    protected readonly definitions = ADMIN_USERS_COLUMNS;

    protected setVisible(id: AdminUsersColumnId, visible: boolean): void {
        this.columns.update(columns => columns.map(column => (column.id === id ? { id, visible } : column)));
    }

    protected move(index: number, offset: -1 | 1): void {
        const columns = [...this.columns()];
        const [moved] = columns.splice(index, 1);
        columns.splice(index + offset, 0, moved);
        this.columns.set(columns);
    }

    protected reset(): void {
        this.columns.set(DEFAULT_ADMIN_USERS_COLUMNS);
    }

    protected cancel(): void {
        this.dialogRef.close();
    }

    protected save(): void {
        this.dialogRef.close(this.columns());
    }
}

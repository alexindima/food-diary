import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import { FdUiCheckboxComponent } from '../checkbox/fd-ui-checkbox';
import { FdUiDialogComponent } from '../dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from '../dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from '../dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from '../dialog/fd-ui-dialog-ref';

export type FdUiTableColumnSetting<Id extends string = string> = { id: Id; visible: boolean };
export type FdUiTableColumnsDialogData<Id extends string = string> = {
    title: string;
    definitions: Readonly<Record<Id, { label: string; required?: boolean }>>;
    columns: ReadonlyArray<FdUiTableColumnSetting<Id>>;
    defaults: ReadonlyArray<FdUiTableColumnSetting<Id>>;
};

@Component({
    selector: 'fd-ui-table-columns-dialog',
    imports: [FdUiButtonComponent, FdUiCheckboxComponent, FdUiDialogComponent, FdUiDialogFooterDirective, TranslatePipe],
    templateUrl: './fd-ui-table-columns-dialog.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiTableColumnsDialogComponent<Id extends string = string> {
    private readonly dialogRef =
        inject<FdUiDialogRef<FdUiTableColumnsDialogComponent<Id>, ReadonlyArray<FdUiTableColumnSetting<Id>>>>(FdUiDialogRef);
    protected readonly data = inject<FdUiTableColumnsDialogData<Id>>(FD_UI_DIALOG_DATA);
    protected readonly columns = signal(this.data.columns);

    protected setVisible(id: Id, visible: boolean): void {
        this.columns.update(columns => columns.map(column => (column.id === id ? { id, visible } : column)));
    }

    protected move(index: number, offset: -1 | 1): void {
        const columns = [...this.columns()];
        const destination = index + offset;
        const moved = columns[index];
        if (moved === undefined || columns[destination] === undefined) {
            return;
        }
        columns.splice(index, 1);
        columns.splice(destination, 0, moved);
        this.columns.set(columns);
    }

    protected reset(): void {
        this.columns.set(this.data.defaults);
    }

    protected cancel(): void {
        this.dialogRef.close();
    }

    protected save(): void {
        this.dialogRef.close(this.columns());
    }
}

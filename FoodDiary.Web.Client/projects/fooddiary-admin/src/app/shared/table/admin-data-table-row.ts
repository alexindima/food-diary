import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, type TemplateRef } from '@angular/core';

import type { AdminDataTable } from './admin-data-table';

@Component({
    selector: 'tr[fdAdminTableRow]',
    imports: [NgTemplateOutlet],
    templateUrl: './admin-data-table-row.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminDataTableRowComponent {
    public readonly columns = input.required<ReturnType<AdminDataTable['columns']>>({ alias: 'fdAdminTableRow' });
    public readonly cells = input.required<Readonly<Record<string, TemplateRef<unknown>>>>();
}

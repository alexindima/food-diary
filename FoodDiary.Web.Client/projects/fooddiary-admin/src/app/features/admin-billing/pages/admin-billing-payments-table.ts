import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { type AdminDataTable, AdminDataTableComponent } from '../../../shared/table/admin-data-table';
import { AdminDataTableRowComponent } from '../../../shared/table/admin-data-table-row';
import type { AdminBillingPaymentViewModel } from '../models/admin-billing-view.models';

@Component({
    selector: 'fd-admin-billing-payments-table',
    imports: [AdminDataTableComponent, AdminDataTableRowComponent, RouterLink, FdUiButtonComponent, TranslatePipe],
    templateUrl: './admin-billing-payments-table.html',
    styleUrl: './admin-billing.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminBillingPaymentsTableComponent {
    public readonly table = input.required<AdminDataTable>();

    public readonly items = input.required<AdminBillingPaymentViewModel[]>();

    public readonly metadataOpen = output<string | null | undefined>();
}

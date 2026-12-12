import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import { type AdminDataTable, AdminDataTableComponent } from '../../../shared/table/admin-data-table';
import { AdminDataTableRowComponent } from '../../../shared/table/admin-data-table-row';
import type { AdminBillingCancellation, AdminBillingCancellationReason } from '../models/admin-billing.models';

@Component({
    selector: 'fd-admin-billing-cancellations-table',
    imports: [AdminDataTableComponent, AdminDataTableRowComponent, AdminUtcDateTimePipe, RouterLink, TranslatePipe],
    templateUrl: './admin-billing-cancellations-table.html',
    styleUrl: './admin-billing.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminBillingCancellationsTableComponent {
    public readonly table = input.required<AdminDataTable>();

    public readonly items = input.required<AdminBillingCancellation[]>();
    public readonly reasons = input.required<AdminBillingCancellationReason[]>();
    public readonly feedbackCount = input.required<number>();
    public readonly totalItems = input.required<number>();
}

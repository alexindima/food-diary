import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { type AdminDataTable, AdminDataTableComponent } from '../../../shared/table/admin-data-table';
import { AdminDataTableRowComponent } from '../../../shared/table/admin-data-table-row';
import type { AdminBillingSubscriptionViewModel } from '../models/admin-billing-view.models';

@Component({
    selector: 'fd-admin-billing-subscriptions-table',
    imports: [AdminDataTableComponent, AdminDataTableRowComponent, RouterLink, TranslatePipe],
    templateUrl: './admin-billing-subscriptions-table.html',
    styleUrl: './admin-billing.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminBillingSubscriptionsTableComponent {
    public readonly table = input.required<AdminDataTable>();

    public readonly items = input.required<AdminBillingSubscriptionViewModel[]>();
}

import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import { type AdminDataTable, AdminDataTableComponent } from '../../../shared/table/admin-data-table';
import { AdminDataTableRowComponent } from '../../../shared/table/admin-data-table-row';
import type { AdminBillingWebhookEventViewModel } from '../models/admin-billing-view.models';

@Component({
    selector: 'fd-admin-billing-webhooks-table',
    imports: [AdminDataTableComponent, AdminDataTableRowComponent, AdminUtcDateTimePipe, RouterLink, FdUiButtonComponent, TranslatePipe],
    templateUrl: './admin-billing-webhooks-table.html',
    styleUrl: './admin-billing.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminBillingWebhooksTableComponent {
    public readonly table = input.required<AdminDataTable>();

    public readonly items = input.required<AdminBillingWebhookEventViewModel[]>();

    public readonly metadataOpen = output<string | null | undefined>();
}

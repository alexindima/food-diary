import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiDialogService } from 'fd-ui-kit';

import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import {
    AdminDataTableComponent,
    adminTableInstant,
    type AdminTableValue,
    createAdminLocalTable,
} from '../../../shared/table/admin-data-table';
import { AdminDataTableRowComponent } from '../../../shared/table/admin-data-table-row';
import { AdminMailMessageDialogComponent } from '../dialogs/admin-mail-message-dialog';
import type { AdminDmarcView } from '../lib/admin-dmarc-loader';
import { DMARC_MAILBOX } from '../lib/admin-mail-inbox-preferences';
import type { AdminMailInboxMessageSummary } from '../models/admin-mail-inbox.data';

@Component({
    selector: 'fd-admin-dmarc-reports',
    imports: [AdminDataTableComponent, AdminDataTableRowComponent, AdminUtcDateTimePipe, RouterLink, TranslatePipe, FdUiButtonComponent],
    templateUrl: './admin-dmarc-reports.html',
    styleUrl: './admin-dmarc-reports.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { class: 'fd-grid fd-gap-card-section' },
})
export class AdminDmarcReportsComponent {
    private readonly dialog = inject(FdUiDialogService);

    protected readonly reportsTable = createAdminLocalTable<AdminDmarcView['reports'][number]>(
        'dmarc-reports',
        'ADMIN_DMARC.REPORTS_TITLE',
        [
            ['received', 'ADMIN_DMARC.RECEIVED', (row): AdminTableValue => adminTableInstant(row.message.receivedAtUtc), 'desc'],
            ['reporter', 'ADMIN_DMARC.REPORTER', 'reporter'],
            ['domain', 'ADMIN_DMARC.DOMAIN', 'domain'],
            ['status', 'ADMIN_DMARC.SOURCE_STATUS', 'status'],
            ['original', 'ADMIN_DMARC.ORIGINAL'],
        ],
    );
    public readonly data = input.required<AdminDmarcView>();
    public readonly retrying = input(false);
    public readonly retryAttachments = output();
    protected readonly reportRows = computed(() => this.reportsTable.rows(this.data().reports));
    protected readonly reportMailbox = DMARC_MAILBOX;
    protected readonly statusLabels = {
        verified: 'ADMIN_DMARC.VERIFIED',
        unverified: 'ADMIN_DMARC.UNVERIFIED',
        unavailable: 'ADMIN_DMARC.UNAVAILABLE',
        'load-error': 'ADMIN_DMARC.LOAD_ERROR',
    } as const;

    protected openReport({ id, subject }: AdminMailInboxMessageSummary): void {
        this.dialog.open(AdminMailMessageDialogComponent, {
            preset: 'detail',
            panelClass: 'fd-admin-mail-message-dialog',
            size: 'xl',
            data: { id, subject },
        });
    }
}

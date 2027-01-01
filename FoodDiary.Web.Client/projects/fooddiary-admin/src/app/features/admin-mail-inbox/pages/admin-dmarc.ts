import { DecimalPipe, PercentPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiSegmentedToggleComponent,
    type FdUiSegmentedToggleOption,
} from 'fd-ui-kit';

import { AdminLoadErrorComponent } from '../../../shared/feedback/admin-load-error';
import { AdminLocalizationService } from '../../../shared/i18n/admin-localization.service';
import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import { firstAdminQueryValue } from '../../../shared/period/admin-query';
import {
    AdminDataTableComponent,
    adminTableInstant,
    type AdminTableValue,
    createAdminLocalTable,
} from '../../../shared/table/admin-data-table';
import { AdminDataTableRowComponent } from '../../../shared/table/admin-data-table-row';
import { AdminDmarcReportsComponent } from '../components/admin-dmarc-reports';
import { type AdminDmarcPeriod, type AdminDmarcView, loadAdminDmarcView, retryAdminDmarcAttachments } from '../lib/admin-dmarc-loader';
import { AdminMailInboxFacade } from '../lib/admin-mail-inbox.facade';

@Component({
    selector: 'fd-admin-dmarc',
    imports: [
        AdminDataTableComponent,
        AdminDataTableRowComponent,
        AdminUtcDateTimePipe,
        DecimalPipe,
        PercentPipe,
        TranslatePipe,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FdUiSegmentedToggleComponent,
        AdminLoadErrorComponent,
        AdminDmarcReportsComponent,
    ],
    templateUrl: './admin-dmarc.html',
    styleUrl: './admin-dmarc.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminDmarcComponent {
    private readonly router = inject(Router);
    private readonly route = inject(ActivatedRoute);
    private readonly facade = inject(AdminMailInboxFacade);
    protected readonly locale = inject(AdminLocalizationService).language;

    protected readonly sourcesTable = createAdminLocalTable<AdminDmarcView['summary']['sources'][number]>(
        'dmarc',
        'ADMIN_DMARC.SOURCE_IP',
        [
            ['sourceIp', 'ADMIN_DMARC.SOURCE_IP', 'sourceIp'],
            ['firstReported', 'ADMIN_DMARC.FIRST_REPORTED', (row): AdminTableValue => adminTableInstant(row.firstReportedAtUtc), 'desc'],
            ['messages', 'ADMIN_DMARC.MESSAGES', 'messages', 'desc'],
            ['passed', 'ADMIN_DMARC.PASSED', 'passed', 'desc'],
            ['failed', 'ADMIN_DMARC.FAILED', 'failed', 'desc'],
            ['unknown', 'ADMIN_DMARC.UNKNOWN', 'unknown', 'desc'],
            ['failureRate', 'ADMIN_DMARC.FAILURE_RATE', 'failureRate', 'desc'],
        ],
    );

    public readonly period = input(undefined, { transform: firstAdminQueryValue });
    protected readonly selectedPeriod = computed<AdminDmarcPeriod>(() => (this.period() === '30' ? '30' : '7'));
    protected readonly periods: Array<FdUiSegmentedToggleOption<AdminDmarcPeriod>> = [
        { value: '7', labelKey: 'ADMIN_DMARC.PERIOD_7' },
        { value: '30', labelKey: 'ADMIN_DMARC.PERIOD_30' },
    ];
    private readonly request = linkedSignal<{ period: AdminDmarcPeriod; retryView?: AdminDmarcView }>(() => ({
        period: this.selectedPeriod(),
    }));
    private readonly reportResource = rxResource({
        params: this.request,
        stream: ({ params }) =>
            params.retryView === undefined
                ? loadAdminDmarcView(this.facade, params.period)
                : retryAdminDmarcAttachments(this.facade, params.retryView),
    });
    protected readonly loading = this.reportResource.isLoading;
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.loading(), this.report() !== null));
    protected readonly report = computed(() =>
        this.reportResource.hasValue() ? this.reportResource.value() : (this.request().retryView ?? null),
    );

    protected readonly sourceRows = computed(() => this.sourcesTable.rows(this.report()?.summary.sources ?? []));

    protected selectPeriod(period: AdminDmarcPeriod): void {
        void this.router.navigate([], { relativeTo: this.route, queryParams: { period } });
    }

    protected retry(): void {
        this.reportResource.reload();
    }

    protected retryAttachments(): void {
        const report = this.report();
        if (report?.hasLoadErrors === true && !this.loading()) {
            this.request.set({ period: this.selectedPeriod(), retryView: report });
        }
    }
}

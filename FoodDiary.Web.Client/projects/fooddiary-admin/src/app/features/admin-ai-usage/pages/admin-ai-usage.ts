import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { convertToParamMap, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiLineChartComponent,
} from 'fd-ui-kit';

import { AdminLocalizationService } from '../../../shared/i18n/admin-localization.service';
import { adminExclusiveDatePeriod, adminPeriod } from '../../../shared/period/admin-period';
import { AdminPeriodControlComponent } from '../../../shared/period/admin-period-control';
import { firstAdminQueryValue } from '../../../shared/period/admin-query';
import { AdminDataTableComponent, createAdminLocalTable } from '../../../shared/table/admin-data-table';
import { AdminDataTableRowComponent } from '../../../shared/table/admin-data-table-row';
import { AdminAiUsageFacade } from '../lib/admin-ai-usage.facade';
import type { AdminAiUsageBreakdown, AdminAiUsageUser } from '../models/admin-ai-usage.data';

@Component({
    selector: 'fd-admin-ai-usage',
    imports: [
        AdminDataTableComponent,
        AdminDataTableRowComponent,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FdUiButtonComponent,
        FdUiLineChartComponent,
        AdminPeriodControlComponent,
        TranslatePipe,
        RouterLink,
        DecimalPipe,
    ],
    templateUrl: './admin-ai-usage.html',
    styleUrl: './admin-ai-usage.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminAiUsageComponent {
    private readonly aiUsageFacade = inject(AdminAiUsageFacade);
    protected readonly locale = inject(AdminLocalizationService).language;

    protected readonly breakdownTable = createAdminLocalTable<AdminAiUsageBreakdown>('ai-usage-breakdown', 'ADMIN_AI.OPERATIONS', [
        ['key', 'ADMIN_COMMON.NAME', 'key'],
        ['inputTokens', 'ADMIN_AI.INPUT', 'inputTokens', 'desc'],
        ['outputTokens', 'ADMIN_AI.OUTPUT', 'outputTokens', 'desc'],
        ['totalTokens', 'ADMIN_AI.TOTAL', 'totalTokens', 'desc'],
    ]);
    protected readonly modelTable = createAdminLocalTable<AdminAiUsageBreakdown>('ai-usage-model', 'ADMIN_AI.MODELS', [
        ['key', 'ADMIN_COMMON.NAME', 'key'],
        ['inputTokens', 'ADMIN_AI.INPUT', 'inputTokens', 'desc'],
        ['outputTokens', 'ADMIN_AI.OUTPUT', 'outputTokens', 'desc'],
        ['totalTokens', 'ADMIN_AI.TOTAL', 'totalTokens', 'desc'],
    ]);
    protected readonly usersTable = createAdminLocalTable<AdminAiUsageUser>('ai-usage-users', 'ADMIN_AI.USERS', [
        ['email', 'ADMIN_COMMON.USER', 'email'],
        ['totalTokens', 'ADMIN_AI.TOTAL', 'totalTokens', 'desc'],
    ]);

    public readonly userId = input(undefined, { transform: firstAdminQueryValue });
    public readonly period = input(undefined, { transform: firstAdminQueryValue });
    public readonly from = input(undefined, { transform: firstAdminQueryValue });
    public readonly to = input(undefined, { transform: firstAdminQueryValue });
    private readonly usageResource = rxResource({
        params: () => {
            const range = adminPeriod(
                convertToParamMap({ period: this.period() ?? null, from: this.from() ?? null, to: this.to() ?? null }),
            );
            if (range === null) {
                return;
            }
            const userId = this.userId();
            return { ...adminExclusiveDatePeriod(range), ...(userId === undefined ? {} : { userId }) };
        },
        stream: ({ params }) => this.aiUsageFacade.getSummary(params),
    });

    protected readonly isLoading = this.usageResource.isLoading;
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.isLoading(), this.usageResource.hasValue()));
    protected readonly failed = computed(() => this.usageResource.error() !== undefined);
    protected readonly report = computed(() => {
        if (!this.usageResource.hasValue()) {
            return null;
        }
        const usage = this.usageResource.value();
        return {
            ...usage,
            userRows: this.usersTable.rows(usage.byUser),
            points: usage.byDay.map(day => ({ label: day.date, value: day.totalTokens })),
            breakdowns: [
                { title: 'ADMIN_AI.OPERATIONS', rows: this.breakdownTable.rows(usage.byOperation), table: this.breakdownTable },
                { title: 'ADMIN_AI.MODELS', rows: this.modelTable.rows(usage.byModel), table: this.modelTable },
            ],
        };
    });

    protected loadUsage(): void {
        this.usageResource.reload();
    }
}

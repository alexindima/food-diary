import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { convertToParamMap } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiCardContentDirective, fdUiCardLoading, FdUiCardSkeletonDirective } from 'fd-ui-kit';

import { AdminLoadErrorComponent } from '../../../shared/feedback/admin-load-error';
import { AdminCalendarDatePipe } from '../../../shared/i18n/admin-calendar-date.pipe';
import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import { adminPeriod } from '../../../shared/period/admin-period';
import { AdminPeriodControlComponent } from '../../../shared/period/admin-period-control';
import { firstAdminQueryValue } from '../../../shared/period/admin-query';
import { AdminDataTableComponent, type AdminTableValue, createAdminLocalTable } from '../../../shared/table/admin-data-table';
import { AdminDataTableRowComponent } from '../../../shared/table/admin-data-table-row';
import { AdminRetentionFacade } from '../lib/admin-retention.facade';
import type { AdminRetentionReport } from '../models/admin-retention';

const PERCENT_SCALE = 100;

@Component({
    selector: 'fd-admin-retention',
    imports: [
        AdminDataTableComponent,
        AdminDataTableRowComponent,
        AdminCalendarDatePipe,
        AdminUtcDateTimePipe,
        TranslatePipe,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        AdminPeriodControlComponent,
        AdminLoadErrorComponent,
    ],
    templateUrl: './admin-retention.html',
    styleUrl: './admin-retention.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { class: 'fd-grid fd-gap-card-group' },
})
export class AdminRetentionComponent {
    private readonly api = inject(AdminRetentionFacade);
    private readonly translate = inject(TranslateService);

    protected readonly activityTable = createAdminLocalTable<AdminRetentionReport['activityByDay'][number]>(
        'retention-activity',
        'ADMIN_RETENTION.ACTIVITY_DAYS',
        [
            ['date', 'ADMIN_RETENTION.DAY', 'date', 'desc'],
            ['activeUsers', 'ADMIN_RETENTION.ACTIVE', 'activeUsers', 'desc'],
            ['mealEntries', 'ADMIN_RETENTION.MEAL_ENTRIES', 'mealEntries', 'desc'],
        ],
    );
    protected readonly cohortsTable = createAdminLocalTable<AdminRetentionReport['cohorts'][number]>(
        'retention-cohorts',
        'ADMIN_RETENTION.COHORTS_TITLE',
        [
            ['date', 'ADMIN_RETENTION.COHORT', 'date', 'desc'],
            ['registered', 'ADMIN_RETENTION.REGISTERED', 'registered', 'desc'],
            [
                'activation',
                'ADMIN_RETENTION.ACTIVATION',
                (row): AdminTableValue => retentionRate(row.activatedWithinSevenDays, row.registered),
                'desc',
            ],
            ['day1', 'D1', (row): AdminTableValue => retentionRate(row.day1, row.registered), 'desc'],
            ['day7', 'D7', (row): AdminTableValue => retentionRate(row.day7, row.registered), 'desc'],
            ['day30', 'D30', (row): AdminTableValue => retentionRate(row.day30, row.registered), 'desc'],
        ],
    );

    public readonly period = input(undefined, { transform: firstAdminQueryValue });
    public readonly from = input(undefined, { transform: firstAdminQueryValue });
    public readonly to = input(undefined, { transform: firstAdminQueryValue });
    public readonly activity_period = input(undefined, { transform: firstAdminQueryValue });
    public readonly activity_from = input(undefined, { transform: firstAdminQueryValue });
    public readonly activity_to = input(undefined, { transform: firstAdminQueryValue });
    private readonly activityPeriod = computed(() =>
        adminPeriod(
            convertToParamMap({
                period: this.activity_period() ?? null,
                from: this.activity_from() ?? null,
                to: this.activity_to() ?? null,
            }),
            '30d',
        ),
    );
    private readonly cohortPeriod = computed(() =>
        adminPeriod(convertToParamMap({ period: this.period() ?? null, from: this.from() ?? null, to: this.to() ?? null }), '90d'),
    );
    private readonly reportResource = rxResource({
        params: () => {
            const range = this.activityPeriod();
            const cohorts = this.cohortPeriod();
            if (range === null || cohorts === null) {
                return;
            }
            return {
                ...range,
                from: range.from ?? '1970-01-01',
                cohortFrom: cohorts.from ?? '1970-01-01',
                cohortTo: cohorts.to,
            };
        },
        stream: ({ params }) => this.api.getReport(params),
    });

    protected readonly report = computed(() => (this.reportResource.hasValue() ? this.reportResource.value() : null));
    protected readonly activityRows = computed(() => this.activityTable.rows(this.report()?.activityByDay ?? []));
    protected readonly cohortRows = computed(() => {
        this.translate.currentLang();
        return this.cohortsTable.rows(this.report()?.cohorts ?? []).map(cohort => ({
            date: cohort.date,
            registered: cohort.registered,
            activation: this.ratio(cohort.activatedWithinSevenDays, cohort.registered),
            day1: this.ratio(cohort.day1, cohort.registered),
            day7: this.ratio(cohort.day7, cohort.registered),
            day30: this.ratio(cohort.day30, cohort.registered),
        }));
    });
    protected readonly loading = this.reportResource.isLoading;
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.loading(), this.report() !== null));
    protected readonly failed = computed(() => this.reportResource.error() !== undefined);

    protected retry(): void {
        this.reportResource.reload();
    }

    private ratio(value: number | null, total: number): string {
        if (value === null) {
            return String(this.translate.instant('ADMIN_RETENTION.IMMATURE'));
        }
        return total === 0 ? '—' : `${((value / total) * PERCENT_SCALE).toFixed(1)}% (${value}/${total})`;
    }
}

function retentionRate(count: number | null, registered: number): number | null {
    return count === null || registered === 0 ? null : count / registered;
}

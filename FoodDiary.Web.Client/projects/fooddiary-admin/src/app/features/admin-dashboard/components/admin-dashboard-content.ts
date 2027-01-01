import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiLineChartComponent, FdUiSelectComponent } from 'fd-ui-kit';

import { AdminLocalizationService } from '../../../shared/i18n/admin-localization.service';
import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import type { AdminReportingPeriod } from '../../../shared/period/admin-reporting-period';
import type { AdminDashboardOverview } from '../models/admin-dashboard-overview.data';

const DAY_MS = 86_400_000;
const DATE_LENGTH = 10;
const MONTH_LENGTH = 7;
const DATE_MONTH_START = 5;
@Component({
    selector: 'fd-admin-dashboard-content',
    imports: [RouterLink, TranslatePipe, FdUiCardComponent, FdUiLineChartComponent, FdUiSelectComponent, AdminUtcDateTimePipe, DecimalPipe],
    templateUrl: './admin-dashboard-content.html',
    styleUrl: '../pages/admin-dashboard.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { class: 'fd-grid fd-gap-card-group' },
})
export class AdminDashboardContentComponent {
    protected readonly locale = inject(AdminLocalizationService).language;

    public readonly data = input.required<AdminDashboardOverview>();
    public readonly periodParams = input.required<AdminReportingPeriod>();
    protected readonly currency = signal<string | null>(null);
    protected readonly currencyOptions = computed(() =>
        [...new Set([...this.data().period.currencies, ...(this.data().previous?.currencies ?? [])].map(item => item.currency))]
            .sort()
            .map(value => ({ value, label: value })),
    );
    protected readonly selectedCurrency = computed(() =>
        this.currencyOptions().some(item => item.value === this.currency()) ? this.currency() : (this.currencyOptions()[0]?.value ?? null),
    );
    protected readonly cards = computed(() => {
        const data = this.data();
        const revenue = data.period.currencies.find(item => item.currency === this.selectedCurrency()) ?? { gross: 0, net: 0 };
        const previous = data.previous?.currencies.find(item => item.currency === this.selectedCurrency()) ?? { gross: 0, net: 0 };
        const earlier = data.previous?.metrics ?? { registrations: 0, payingUsers: 0, aiTokens: 0 };
        return [
            {
                key: 'GROSS',
                value: revenue.gross,
                previous: previous.gross,
                currency: this.selectedCurrency(),
                digits: '1.2-2',
                hint: 'ADMIN_OVERVIEW.GROSS_HINT',
            },
            {
                key: 'NET',
                value: revenue.net,
                previous: previous.net,
                currency: this.selectedCurrency(),
                digits: '1.2-2',
                hint: 'ADMIN_OVERVIEW.NET_HINT',
            },
            {
                key: 'REGISTRATIONS',
                value: data.period.metrics.registrations,
                previous: earlier.registrations,
                currency: '',
                digits: '1.0-0',
                hint: 'ADMIN_OVERVIEW.REGISTRATIONS_HINT',
            },
            {
                key: 'PAYING_USERS',
                value: data.period.metrics.payingUsers,
                previous: earlier.payingUsers,
                currency: '',
                digits: '1.0-0',
                hint: 'ADMIN_OVERVIEW.PAYING_HINT',
            },
            {
                key: 'AI_TOKENS',
                value: data.period.metrics.aiTokens,
                previous: earlier.aiTokens,
                currency: '',
                digits: '1.0-0',
                hint: 'ADMIN_OVERVIEW.AI_HINT',
            },
        ];
    });
    protected readonly revenuePoints = computed(() => this.points('revenue'));
    protected readonly registrationPoints = computed(() => this.points('registrations'));
    protected readonly aiPoints = computed(() => this.points('aiTokens'));

    protected readonly periodEnd = computed(() => this.lastDate(this.data().toUtc));
    protected readonly previousPeriodEnd = computed(() => {
        const previous = this.data().previous;
        return previous === null ? null : this.lastDate(previous.toUtc);
    });
    private lastDate(exclusiveEnd: string): string {
        return new Date(Date.parse(exclusiveEnd) - DAY_MS).toISOString().slice(0, DATE_LENGTH);
    }

    private points(metric: 'revenue' | 'registrations' | 'aiTokens'): Array<{ label: string; value: number }> {
        return this.data().period.metrics.trend.map(point => ({
            label: this.data().interval === 'month' ? point.date.slice(0, MONTH_LENGTH) : point.date.slice(DATE_MONTH_START, DATE_LENGTH),
            value:
                metric === 'revenue' ? (point.revenue.find(item => item.currency === this.selectedCurrency())?.gross ?? 0) : point[metric],
        }));
    }
}

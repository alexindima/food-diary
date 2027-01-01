import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiDateInputComponent,
    FdUiSelectComponent,
} from 'fd-ui-kit';

import { adminPeriod, adminPeriodInputDate } from '../../../shared/period/admin-period';
import { ADMIN_DATE_TEXT_LENGTH, firstAdminQueryValue } from '../../../shared/period/admin-query';
import type { AdminReportingPeriod } from '../../../shared/period/admin-reporting-period';
import { AdminDashboardContentComponent } from '../components/admin-dashboard-content';
import { AdminDashboardFacade } from '../lib/admin-dashboard.facade';
import type { DashboardRange } from '../models/admin-dashboard-overview.data';

const PRESETS = ['today', '7d', '30d', '90d', 'month', 'all', 'custom'] as const;
type Preset = (typeof PRESETS)[number];
const dashboardPreset = (value: string | null): Preset => PRESETS.find(item => item === value) ?? 'month';

@Component({
    selector: 'fd-admin-dashboard',
    imports: [
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        TranslatePipe,
        AdminDashboardContentComponent,
        FdUiButtonComponent,
        FdUiSelectComponent,
        FdUiDateInputComponent,
    ],
    templateUrl: './admin-dashboard.html',
    styleUrl: './admin-dashboard.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminDashboardComponent {
    private readonly dashboard = inject(AdminDashboardFacade);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);

    public readonly period = input(undefined, { transform: firstAdminQueryValue });
    public readonly from = input(undefined, { transform: firstAdminQueryValue });
    public readonly to = input(undefined, { transform: firstAdminQueryValue });
    protected readonly today = new Date().toISOString().slice(0, ADMIN_DATE_TEXT_LENGTH);
    private readonly appliedPeriod = computed(() => {
        const preset = dashboardPreset(this.period() ?? null);
        const from = this.from() ?? null;
        const to = this.to() ?? null;
        return { preset, from, to, range: this.range(preset, from, to) };
    });
    protected readonly periodParams = computed((): AdminReportingPeriod => {
        const { preset: period, range } = this.appliedPeriod();
        return period === 'custom' ? { period, from: range?.from, to: range?.to } : { period };
    });
    protected readonly preset = linkedSignal(() => this.appliedPeriod().preset);
    protected readonly draftFrom = linkedSignal<string | Date | null>(() => this.appliedPeriod().from);
    protected readonly draftTo = linkedSignal<string | Date | null>(() => this.appliedPeriod().to);
    protected readonly invalid = linkedSignal(() => this.appliedPeriod().range === null);
    private readonly refreshRevision = signal(0);
    private readonly overviewResource = rxResource({
        params: () => {
            const range = this.appliedPeriod().range;
            return range === null ? undefined : { range, revision: this.refreshRevision() };
        },
        stream: ({ params }) => this.dashboard.getOverview(params.range),
    });
    protected readonly metricLabels = [
        { title: 'ADMIN_OVERVIEW.GROSS', hint: 'ADMIN_OVERVIEW.GROSS_HINT' },
        { title: 'ADMIN_OVERVIEW.NET', hint: 'ADMIN_OVERVIEW.NET_HINT' },
        { title: 'ADMIN_OVERVIEW.REGISTRATIONS', hint: 'ADMIN_OVERVIEW.REGISTRATIONS_HINT' },
        { title: 'ADMIN_OVERVIEW.PAYING_USERS', hint: 'ADMIN_OVERVIEW.PAYING_HINT' },
        { title: 'ADMIN_OVERVIEW.AI_TOKENS', hint: 'ADMIN_OVERVIEW.AI_HINT' },
    ];
    protected readonly data = computed(() => (this.overviewResource.hasValue() ? this.overviewResource.value() : null));
    protected readonly isLoading = this.overviewResource.isLoading;
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.isLoading(), this.data() !== null));
    protected readonly failed = computed(() => this.overviewResource.error() !== undefined);

    protected setPreset(value: string | null): void {
        const preset = dashboardPreset(value);
        this.preset.set(preset);
        if (preset !== 'custom') {
            this.apply();
        }
    }

    protected apply(): void {
        const preset = this.preset();
        const range = this.range(preset, this.draftFrom(), this.draftTo());
        this.invalid.set(range === null);
        if (range === null) {
            return;
        }
        void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: {
                period: preset,
                from: preset === 'custom' ? range.from : null,
                to: preset === 'custom' ? range.to : null,
            },
            queryParamsHandling: 'merge',
        });
    }

    protected reload(): void {
        // Keep the current reading on refresh, but supersede a pending request if reload is unavailable.
        if (!this.overviewResource.reload()) {
            this.refreshRevision.update(revision => revision + 1);
        }
    }

    private range(period: Preset, from: string | Date | null, to: string | Date | null): DashboardRange | null {
        if (period === 'all') {
            return { allTime: true };
        }
        return adminPeriod(convertToParamMap({ period, from: adminPeriodInputDate(from), to: adminPeriodInputDate(to) }));
    }
}

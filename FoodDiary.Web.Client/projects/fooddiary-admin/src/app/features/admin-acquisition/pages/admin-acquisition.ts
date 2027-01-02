import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiCardSurfaceDirective,
    FdUiInputComponent,
    FdUiSelectComponent,
} from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { map } from 'rxjs';

import { AdminLoadErrorComponent } from '../../../shared/feedback/admin-load-error';
import { AdminLocalizationService } from '../../../shared/i18n/admin-localization.service';
import { adminRouteInputsMatch, navigateToAdminPage, restoreAdminPage } from '../../../shared/period/admin-pagination';
import { adminPeriod, adminUtcPeriod } from '../../../shared/period/admin-period';
import { AdminPeriodControlComponent } from '../../../shared/period/admin-period-control';
import { ADMIN_DATE_TEXT_LENGTH, adminPage, firstAdminQueryValue } from '../../../shared/period/admin-query';
import {
    AdminDataTableComponent,
    adminTableQuery,
    type AdminTableValue,
    createAdminLocalTable,
    createAdminRoutedTable,
} from '../../../shared/table/admin-data-table';
import { AdminDataTableRowComponent } from '../../../shared/table/admin-data-table-row';
import { AdminAcquisitionComparisonComponent } from '../components/admin-acquisition-comparison';
import { AdminAcquisitionLinkPreviewComponent } from '../components/admin-acquisition-link-preview';
import { AdminAcquisitionFacade } from '../lib/admin-acquisition.facade';
import type { MarketingAttributionBreakdown, MarketingAttributionRecentEvent } from '../models/admin-acquisition.data';

const PERCENT_SCALE = 100;
const HOURS_PER_DAY = 24;
const MAX_LANDING_PATH_LENGTH = 512;

type AttributionEventFilter = 'all' | 'page_landing' | 'signup_completed' | 'premium_started';
type AttributionChannelFilter = 'all' | 'tracked' | 'direct';
type AcquisitionReportQuery = Record<string, string | number> & { page: number; limit: number };
type AcquisitionEventFilters = { search: string; eventType: AttributionEventFilter; channel: AttributionChannelFilter };

type CampaignUrlBuilderModel = {
    baseUrl: string;
    source: string;
    medium: string;
    campaign: string;
    content: string;
    term: string;
};

@Component({
    selector: 'fd-admin-acquisition',
    imports: [
        FdUiCardSurfaceDirective,
        AdminDataTableComponent,
        AdminDataTableRowComponent,
        FdUiSelectComponent,
        FdUiInputComponent,
        AdminPeriodControlComponent,
        AdminLoadErrorComponent,
        AdminAcquisitionComparisonComponent,
        AdminAcquisitionLinkPreviewComponent,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        NgTemplateOutlet,
    ],
    templateUrl: './admin-acquisition.html',
    styleUrl: './admin-acquisition.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminAcquisitionComponent {
    private readonly translate = inject(TranslateService);
    private readonly localization = inject(AdminLocalizationService);
    private readonly acquisitionFacade = inject(AdminAcquisitionFacade);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);

    protected readonly campaignsTable = createAdminLocalTable<MarketingAttributionBreakdown>(
        'acquisition-campaigns',
        'ADMIN_ACQUISITION.CAMPAIGNS.TITLE',
        [
            ['campaign', 'ADMIN_ACQUISITION.CAMPAIGNS.NAME', 'campaign'],
            ['source', 'ADMIN_ACQUISITION.CAMPAIGNS.SOURCE_MEDIUM', (row): AdminTableValue => `${row.source} / ${row.medium}`],
            ['visits', 'ADMIN_ACQUISITION.visits', 'visits', 'desc'],
            ['signups', 'ADMIN_ACQUISITION.signups', 'signups', 'desc'],
            ['signupRatePercent', 'ADMIN_ACQUISITION.CAMPAIGNS.VISIT_TO_SIGNUP', 'signupRatePercent', 'desc'],
            ['premiumStarts', 'Premium', 'premiumStarts', 'desc'],
        ],
    );
    protected readonly channelsTable = createAdminLocalTable<MarketingAttributionBreakdown>(
        'acquisition-channels',
        'ADMIN_ACQUISITION.CHANNELS.TITLE',
        [
            ['source', 'ADMIN_ACQUISITION.CHANNELS.SOURCE', 'source'],
            ['medium', 'ADMIN_ACQUISITION.CHANNELS.MEDIUM', 'medium'],
            ['anonymousVisitors', 'ADMIN_ACQUISITION.CHANNELS.VISITORS', 'anonymousVisitors', 'desc'],
            ['sessions', 'ADMIN_ACQUISITION.CHANNELS.SESSIONS', 'sessions', 'desc'],
            ['visits', 'ADMIN_ACQUISITION.visits', 'visits', 'desc'],
            ['signups', 'ADMIN_ACQUISITION.signups', 'signups', 'desc'],
            ['signupRatePercent', 'ADMIN_ACQUISITION.CHANNELS.CONVERSION', 'signupRatePercent', 'desc'],
            ['premiumStarts', 'Premium', 'premiumStarts', 'desc'],
        ],
    );
    protected readonly eventsTable = createAdminRoutedTable(
        'acquisition-events',
        'ADMIN_ACQUISITION.EVENTS.TITLE',
        [
            ['date', 'ADMIN_ACQUISITION.EVENTS.TIME', 'desc'],
            ['event', 'ADMIN_ACQUISITION.EVENTS.EVENT', 'asc'],
            ['attribution', 'ADMIN_ACQUISITION.EVENTS.ATTRIBUTION', 'asc'],
            ['landing', 'ADMIN_ACQUISITION.EVENTS.LANDING_PAGE', 'asc'],
            ['creative', 'ADMIN_ACQUISITION.EVENTS.CREATIVE_TERM'],
        ],
        () => this.sort(),
    );
    public readonly sort = input(undefined, { transform: firstAdminQueryValue });
    public readonly page = input(undefined, { transform: firstAdminQueryValue });
    public readonly search = input(undefined, { transform: firstAdminQueryValue });
    public readonly eventType = input(undefined, { transform: firstAdminQueryValue });
    public readonly channel = input(undefined, { transform: firstAdminQueryValue });
    public readonly period = input(undefined, { transform: firstAdminQueryValue });
    public readonly from = input(undefined, { transform: firstAdminQueryValue });
    public readonly to = input(undefined, { transform: firstAdminQueryValue });
    private readonly queryInputs = computed(() => ({
        sort: this.sort(),
        page: this.page(),
        search: this.search(),
        eventType: this.eventType(),
        channel: this.channel(),
        period: this.period(),
        from: this.from(),
        to: this.to(),
    }));
    private readonly appliedQuery = computed(() => {
        const { page, search, eventType = 'all', channel = 'all', period, from, to } = this.queryInputs();
        const filters: AcquisitionEventFilters = {
            search: search ?? '',
            eventType: this.isEventFilter(eventType) ? eventType : 'all',
            channel: this.isChannelFilter(channel) ? channel : 'all',
        };
        return {
            page: adminPage(page ?? null),
            filters,
            periodParams: convertToParamMap({ period: period ?? null, from: from ?? null, to: to ?? null }),
        };
    });
    protected readonly eventPageSize = 50;
    private readonly requestedReport = linkedSignal(() => this.buildRequest());
    private readonly reportResource = rxResource({
        params: this.requestedReport,
        stream: ({ params }) =>
            this.acquisitionFacade.getRange(params).pipe(
                map(report => {
                    if (this.requestedReport() !== params || !adminRouteInputsMatch(this.route, this.queryInputs())) {
                        return null;
                    }
                    const correctingPage = restoreAdminPage(this.router, this.route, params.page, {
                        totalItems: report.eventTotal,
                        pageSize: params.limit,
                    });
                    return correctingPage ? null : report;
                }),
            ),
    });

    protected readonly report = computed(() => (this.reportResource.hasValue() ? this.reportResource.value() : null));
    private readonly dateFormatter = computed(() => {
        this.translate.currentLang();
        return new Intl.DateTimeFormat(this.localization.getLanguage(), {
            timeZone: 'UTC',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    });
    protected readonly summary = computed(() => {
        const current = this.report()?.current;
        if (current === undefined) {
            return null;
        }
        return {
            ...current,
            window: this.formatWindow(current.windowHours),
            updated: this.formatRelativeDate(current.generatedAtUtc),
            lastEvent: this.formatRelativeDate(current.lastEventAtUtc),
            signupRate: current.signupRatePercent.toFixed(1),
            premiumRate: current.premiumRatePercent.toFixed(1),
            recentEvents: current.recentEvents.map(event => ({
                ...event,
                dateLabel: this.formatRelativeDate(event.occurredAtUtc),
                typeKey: this.formatEventType(event.eventType),
                attribution: this.formatAttribution(event),
            })),
        };
    });
    protected readonly campaignRows = computed(() => this.campaignsTable.rows(this.report()?.current.topCampaigns ?? []).map(breakdownRow));
    protected readonly channelRows = computed(() => this.channelsTable.rows(this.report()?.current.topSources ?? []).map(breakdownRow));
    // Keep the loading state while the URL switches to the corrected page.
    protected readonly isLoading = computed(
        () => this.reportResource.isLoading() || (this.reportResource.hasValue() && this.reportResource.value() === null),
    );
    protected readonly failed = computed(() => this.reportResource.error() !== undefined);
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.isLoading(), this.report() !== null));
    protected readonly currentPage = computed(() => this.appliedQuery().page);
    protected readonly eventSearch = linkedSignal(() => this.appliedQuery().filters.search);
    protected readonly eventSearchMaxLength = 320;
    protected readonly utmMaxLength = 160;
    protected readonly eventTypeFilter = linkedSignal(() => this.appliedQuery().filters.eventType);
    protected readonly channelFilter = linkedSignal(() => this.appliedQuery().filters.channel);
    protected readonly builderModel = signal<CampaignUrlBuilderModel>({
        baseUrl: 'https://fooddiary.club/',
        source: 'telegram',
        medium: 'social',
        campaign: '2026_07_launch',
        content: 'creative_a',
        term: '',
    });
    protected readonly campaignUrl = computed(() => this.buildCampaignUrl());
    protected readonly builderValidation = computed(() => {
        const model = this.builderModel();
        const values = [model.source, model.medium, model.campaign, model.content, model.term];
        if (values.some(value => value.trim().length > this.utmMaxLength)) {
            return { key: 'ADMIN_ACQUISITION.UTM_LIMIT', max: this.utmMaxLength };
        }
        const url = new URL(this.campaignUrl());
        return url.pathname.length + url.search.length > MAX_LANDING_PATH_LENGTH
            ? { key: 'ADMIN_ACQUISITION.LINK_PATH_LIMIT', max: MAX_LANDING_PATH_LENGTH }
            : null;
    });
    protected readonly attributionRate = computed(() => {
        const data = this.summary();
        if (data === null || data.visits === 0) {
            return '0';
        }

        return ((data.attributedVisits / data.visits) * PERCENT_SCALE).toFixed(1);
    });
    protected loadSummary(): void {
        const next = this.buildRequest();
        const previous = this.requestedReport();
        if (next?.['fromUtc'] === previous?.['fromUtc'] && next?.['toUtc'] === previous?.['toUtc'] && this.reportResource.reload()) {
            return;
        }
        this.requestedReport.set(next);
    }

    private buildRequest(): AcquisitionReportQuery | undefined {
        const { filters, page, periodParams } = this.appliedQuery();
        const range = adminPeriod(periodParams, '30d');
        if (range === null) {
            return undefined;
        }
        const dates = adminUtcPeriod({
            from: range.from ?? '1970-01-01',
            to: range.to ?? new Date().toISOString().slice(0, ADMIN_DATE_TEXT_LENGTH),
        });
        return adminTableQuery(this.eventsTable, {
            ...dates,
            page,
            limit: this.eventPageSize,
            eventType: filters.eventType === 'all' ? '' : filters.eventType,
            channel: filters.channel === 'all' ? '' : filters.channel,
            search: filters.search,
        });
    }

    private formatAttribution(event: MarketingAttributionRecentEvent): string {
        const source = event.utmSource ?? event.referrerHost ?? 'direct';
        const medium = event.utmMedium ?? (event.referrerHost === null ? 'none' : 'referral');
        const campaign = event.utmCampaign ?? 'none';
        return `${source} / ${medium} / ${campaign}`;
    }

    protected setEventTypeFilter(value: string | null): void {
        if (value !== null && this.isEventFilter(value)) {
            this.eventTypeFilter.set(value);
            this.applyEventFilters();
        }
    }

    protected setChannelFilter(value: string | null): void {
        if (value !== null && this.isChannelFilter(value)) {
            this.channelFilter.set(value);
            this.applyEventFilters();
        }
    }

    protected applyEventFilters(): void {
        void this.router.navigate([], {
            relativeTo: this.route,
            queryParamsHandling: 'merge',
            queryParams: { eventType: this.eventTypeFilter(), channel: this.channelFilter(), search: this.eventSearch(), page: 1 },
        });
    }

    protected goToPage(page: number): void {
        navigateToAdminPage(this.router, this.route, page);
    }

    protected setEventSearch(value: string | number | null): void {
        this.eventSearch.set(value?.toString() ?? '');
    }

    private formatEventType(value: string): string {
        switch (value) {
            case 'page_landing': {
                return 'ADMIN_ACQUISITION.EVENTS.VISIT';
            }
            case 'signup_completed': {
                return 'ADMIN_ACQUISITION.EVENTS.SIGNUP';
            }
            case 'premium_started': {
                return 'ADMIN_ACQUISITION.EVENTS.PREMIUM';
            }
            default: {
                return value;
            }
        }
    }

    private formatWindow(hours: number): string {
        if (hours <= HOURS_PER_DAY) {
            return String(this.translate.instant('ADMIN_ACQUISITION.OVERVIEW.HOURS', { count: hours }));
        }

        const days = hours / HOURS_PER_DAY;
        return String(this.translate.instant('ADMIN_ACQUISITION.OVERVIEW.DAYS', { count: days }));
    }

    protected updateBuilderField(field: keyof CampaignUrlBuilderModel, value: string | number | null): void {
        this.builderModel.update(model => ({ ...model, [field]: value?.toString() ?? '' }));
    }

    private formatRelativeDate(value: string | null): string {
        if (value === null) {
            return '-';
        }

        return this.dateFormatter().format(new Date(value));
    }

    private buildCampaignUrl(): string {
        const model = this.builderModel();
        const rawBaseUrl = model.baseUrl.trim().length > 0 ? model.baseUrl.trim() : 'https://fooddiary.club/';
        let url: URL;
        try {
            url = new URL(rawBaseUrl, 'https://fooddiary.club/');
        } catch {
            url = new URL('https://fooddiary.club/');
        }

        this.setParam(url, 'utm_source', model.source);
        this.setParam(url, 'utm_medium', model.medium);
        this.setParam(url, 'utm_campaign', model.campaign);
        this.setParam(url, 'utm_content', model.content);
        this.setParam(url, 'utm_term', model.term);
        url.search = url.search.replaceAll('+', '%20');
        return url.toString();
    }

    private setParam(url: URL, key: string, value: string): void {
        const normalized = value.trim();
        if (normalized.length === 0) {
            url.searchParams.delete(key);
            return;
        }

        url.searchParams.set(key, normalized);
    }

    private isEventFilter(value: string): value is AttributionEventFilter {
        return value === 'all' || value === 'page_landing' || value === 'signup_completed' || value === 'premium_started';
    }

    private isChannelFilter(value: string): value is AttributionChannelFilter {
        return value === 'all' || value === 'tracked' || value === 'direct';
    }
}

function breakdownRow(item: MarketingAttributionBreakdown): MarketingAttributionBreakdown & { key: string; signupRate: string } {
    return {
        ...item,
        key: item.campaign === 'all' ? `${item.source} / ${item.medium}` : `${item.source} / ${item.medium} / ${item.campaign}`,
        signupRate: item.signupRatePercent.toFixed(1),
    };
}

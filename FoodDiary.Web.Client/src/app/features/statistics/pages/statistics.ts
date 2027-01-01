import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import {
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiHintDirective,
    FdUiIconComponent,
    FdUiInlineAlertComponent,
    FdUiMenuComponent,
    FdUiMenuItemComponent,
    FdUiMenuTriggerDirective,
} from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';

import { ErrorStateComponent } from '../../../components/shared/error-state/error-state';
import { PageBodyComponent } from '../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../components/shared/page-header/page-header';
import { PageSkeletonComponent } from '../../../components/shared/page-skeleton/page-skeleton';
import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { resolveAppLocale } from '../../../shared/lib/locale.constants';
import type { ExportFormat } from '../../../shared/models/export.models';
import { LocalizedTourDefinitionService } from '../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../shared/ui/layout/page-container.directive';
import { StatisticsBodyTrendCardComponent } from '../components/statistics-body-trend-card/statistics-body-trend-card';
import { StatisticsDietStabilityCardComponent } from '../components/statistics-diet-stability-card/statistics-diet-stability-card';
import { StatisticsMealStructureCardComponent } from '../components/statistics-meal-structure-card/statistics-meal-structure-card';
import { StatisticsNutritionTrendCardComponent } from '../components/statistics-nutrition-trend-card/statistics-nutrition-trend-card';
import { StatisticsOverviewCardComponent } from '../components/statistics-overview-card/statistics-overview-card';
import { StatisticsPeriodComponent } from '../components/statistics-period/statistics-period';
import { StatisticsFacade } from '../lib/statistics.facade';
import { connectStatisticsDevelopmentScreen } from '../lib/statistics-development';
import { firstStatisticsQueryValue } from '../lib/statistics-route-query';
import { connectStatisticsRouteState } from '../lib/statistics-route-state';
import { STATISTICS_TOUR } from './statistics-tour';

@Component({
    selector: 'fd-statistics',
    imports: [
        TranslatePipe,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FdUiHintDirective,
        FdUiIconComponent,
        FdUiInlineAlertComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
        FdUiButtonComponent,
        PageHeaderComponent,
        PageBodyComponent,
        FdPageContainerDirective,
        StatisticsPeriodComponent,
        ErrorStateComponent,
        PageSkeletonComponent,
        StatisticsOverviewCardComponent,
        StatisticsNutritionTrendCardComponent,
        StatisticsMealStructureCardComponent,
        StatisticsBodyTrendCardComponent,
        StatisticsDietStabilityCardComponent,
        NgTemplateOutlet,
    ],
    templateUrl: './statistics.html',
    styleUrl: './statistics.scss',
    providers: [StatisticsFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatisticsComponent {
    protected readonly facade = inject(StatisticsFacade);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    private readonly toasts = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);

    public readonly range = input(null, { transform: firstStatisticsQueryValue });
    public readonly periodOffset = input(null, { transform: firstStatisticsQueryValue });
    public readonly nutritionTab = input(null, { transform: firstStatisticsQueryValue });
    public readonly dateFrom = input(null, { transform: firstStatisticsQueryValue });
    public readonly dateTo = input(null, { transform: firstStatisticsQueryValue });
    public readonly stepDays = input(null, { transform: firstStatisticsQueryValue });

    public constructor() {
        connectStatisticsDevelopmentScreen(this.facade);
        connectStatisticsRouteState(this.facade, () => ({
            range: this.range(),
            periodOffset: this.periodOffset(),
            nutritionTab: this.nutritionTab(),
            dateFrom: this.dateFrom(),
            dateTo: this.dateTo(),
            stepDays: this.stepDays(),
        }));
        effect(onCleanup => {
            if (!this.facade.comparisonFailed()) {
                return;
            }
            this.language();
            const toast = untracked(() =>
                this.toasts.error(this.translate.instant('STATISTICS.COMPARISON_FAILED'), {
                    action: this.translate.instant('ERRORS.RETRY'),
                }),
            );
            const action = toast.onAction().subscribe(() => {
                this.facade.retryComparison();
            });
            onCleanup(() => {
                action.unsubscribe();
                toast.dismiss();
            });
        });
    }

    protected readonly cardLoading = computed(() => {
        const current = this.facade.hasStatisticsResponse();
        return fdUiCardLoading(this.facade.isLoading() || !current, current);
    });
    protected readonly editing = signal(false);
    private readonly language = injectCurrentLanguage();
    protected readonly caption = computed(() => {
        const { start, end } = this.facade.currentRange();
        return new Intl.DateTimeFormat(resolveAppLocale(this.language()), { day: 'numeric', month: 'short', year: 'numeric' }).formatRange(
            start,
            end,
        );
    });
    protected shift(direction: -1 | 1): void {
        this.editing.set(false);
        this.facade.shift(direction);
    }
    protected startStatisticsTour(): void {
        this.tourService.start(this.localizedTour.build(STATISTICS_TOUR), { force: true });
    }
    protected exportDiary(format: ExportFormat): void {
        this.facade.exportDiary(format);
    }
}

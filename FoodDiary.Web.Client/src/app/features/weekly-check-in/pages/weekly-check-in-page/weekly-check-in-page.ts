import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiHintDirective, FdUiIconComponent, FdUiWeekPickerComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';

import { ErrorStateComponent } from '../../../../components/shared/error-state/error-state';
import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { MeasurementUnitPipe, MeasurementValuePipe } from '../../../../shared/measurements/measurement-display.pipe';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import type { CalendarDate } from '../../../../shared/models/semantics/date-value';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { WeeklyGoalDialogComponent, type WeeklyGoalDialogData } from '../../dialogs/weekly-goal-dialog/weekly-goal-dialog';
import { WeeklyReviewDialogComponent, type WeeklyReviewDialogData } from '../../dialogs/weekly-review-dialog/weekly-review-dialog';
import { WeeklyCheckInFacade } from '../../lib/weekly-check-in.facade';
import type { WeeklyReviewViewModel } from '../../lib/weekly-check-in.types';
import type { WeeklyGoal } from '../../models/weekly-goal.data';
import { WEEKLY_CHECK_IN_TOUR } from './weekly-check-in-tour';

@Component({
    selector: 'fd-weekly-check-in-page',
    imports: [
        TranslatePipe,
        MeasurementUnitPipe,
        MeasurementValuePipe,
        LocalizedNumberPipe,
        FdUiHintDirective,
        FdUiIconComponent,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiWeekPickerComponent,
        PageHeaderComponent,
        PageBodyComponent,
        ErrorStateComponent,
        FdPageContainerDirective,
    ],
    templateUrl: './weekly-check-in-page.html',
    styleUrl: './weekly-check-in-page.scss',
    providers: [WeeklyCheckInFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeeklyCheckInPageComponent {
    private static readonly SUMMARY_INSIGHT_LIMIT = 3;

    private readonly facade = inject(WeeklyCheckInFacade);
    private readonly localDay = inject(CurrentLocalDayService);
    private readonly dialogService = inject(FdUiDialogService);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    protected readonly measurements = inject(MeasurementSystemService);

    private readonly review = this.facade.review;

    protected readonly isLoading = this.facade.isLoading;
    protected readonly isRefreshing = this.facade.isRefreshing;
    protected readonly hasDataError = this.facade.hasDataError;
    protected readonly thisWeek = this.facade.thisWeek;
    protected readonly report = computed(() => {
        const review = this.review();
        if (review === null) {
            return null;
        }

        const limit = WeeklyCheckInPageComponent.SUMMARY_INSIGHT_LIMIT;
        return {
            review,
            summaryInsights: review.insights.slice(0, limit),
            remainingInsightCount: Math.max(review.insights.length - limit, 0),
        };
    });
    protected readonly weightChange = computed(() => {
        const week = this.thisWeek();
        const start = week?.weightStart ?? null;
        const end = week?.weightEnd ?? null;
        return start === null || end === null ? null : end - start;
    });
    protected readonly weeklyGoal = this.facade.weeklyGoal;
    protected readonly selectedWeekGoal = this.facade.selectedWeekGoal;
    protected readonly isGoalLoading = this.facade.isGoalLoading;
    protected readonly isSelectedWeekGoalLoading = this.facade.isSelectedWeekGoalLoading;
    protected readonly hasGoalError = this.facade.hasGoalError;
    protected readonly hasSelectedWeekGoalError = this.facade.hasSelectedWeekGoalError;
    protected readonly selectedWeek = this.facade.selectedWeek;
    protected readonly isSelectedWeekPast = this.facade.isSelectedWeekPast;
    protected readonly isGoalPeriodClosed = this.facade.isGoalPeriodClosed;
    protected readonly showNextWeekGoalProgress = computed(() => !this.isGoalPeriodClosed() || this.weeklyGoal() !== null);
    protected readonly nextWeekGoalCopyKey = computed(() =>
        this.isGoalPeriodClosed() ? 'WEEKLY_CHECK_IN.GOAL.CLOSED_COPY' : 'WEEKLY_CHECK_IN.GOAL.ACTIVE_COPY',
    );
    protected readonly nextWeekEmptyTitleKey = computed(() =>
        this.isGoalPeriodClosed() ? 'WEEKLY_CHECK_IN.GOAL.CLOSED_TITLE' : this.review()?.focusTitleKey,
    );
    protected readonly nextWeekEmptyCopyKey = computed(() =>
        this.isGoalPeriodClosed() ? 'WEEKLY_CHECK_IN.GOAL.CLOSED_EMPTY_COPY' : this.review()?.focusDescriptionKey,
    );
    protected readonly maximumWeek = this.localDay.today;
    protected readonly language = injectCurrentLanguage();

    public constructor() {
        this.facade.initialize();
    }

    protected startWeeklyCheckInTour(force = true): void {
        if (this.isLoading() || this.report() === null) {
            return;
        }
        this.tourService.start(this.localizedTour.build(WEEKLY_CHECK_IN_TOUR), { force });
    }

    protected openGoalDialog(): void {
        if (this.isGoalPeriodClosed() || this.hasGoalError() || this.isGoalLoading()) {
            return;
        }

        this.openGoalDialogForWeek(this.facade.goalWeekStartIso(), this.weeklyGoal(), 'WEEKLY_CHECK_IN.GOAL.DIALOG_TITLE');
    }

    protected openSelectedWeekGoalDialog(): void {
        if (this.isSelectedWeekPast() || this.hasSelectedWeekGoalError() || this.isSelectedWeekGoalLoading()) {
            return;
        }

        this.openGoalDialogForWeek(
            this.facade.selectedWeekStartIso(),
            this.selectedWeekGoal(),
            'WEEKLY_CHECK_IN.GOAL.CURRENT_DIALOG_TITLE',
        );
    }

    protected retryNextWeekGoal(): void {
        this.facade.retryNextWeekGoal();
    }

    protected retryData(): void {
        this.facade.retryData();
    }

    protected retrySelectedWeekGoal(): void {
        this.facade.retrySelectedWeekGoal();
    }

    protected openDetailedReport(review: WeeklyReviewViewModel): void {
        const week = this.thisWeek();
        if (week === undefined) {
            return;
        }

        this.dialogService.open<WeeklyReviewDialogComponent, WeeklyReviewDialogData>(WeeklyReviewDialogComponent, {
            preset: 'detail',
            data: { review, week, goal: this.weeklyGoal() },
        });
    }

    private openGoalDialogForWeek(weekStart: CalendarDate, goal: WeeklyGoal | null, titleKey: string): void {
        this.dialogService.open<WeeklyGoalDialogComponent, WeeklyGoalDialogData, WeeklyGoal | null>(WeeklyGoalDialogComponent, {
            preset: 'form',
            data: {
                weekStart,
                titleKey,
                goal,
                saveGoalAsync: async payload => this.facade.saveGoalAsync(payload),
            },
        });
    }
}

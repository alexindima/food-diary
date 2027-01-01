import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import {
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiHintDirective,
    FdUiWeekPickerComponent,
} from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';

import { ErrorStateComponent } from '../../../../components/shared/error-state/error-state';
import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { formatDateInputValue, parseLocalDateInputValue } from '../../../../shared/lib/local-date.utils';
import type { CalendarDate } from '../../../../shared/models/semantics/date-value';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { WeeklyAnalysisComponent } from '../../components/weekly-analysis/weekly-analysis';
import { WeeklyGoalDialogComponent, type WeeklyGoalDialogData } from '../../dialogs/weekly-goal-dialog/weekly-goal-dialog';
import { WeeklyReviewDialogComponent, type WeeklyReviewDialogData } from '../../dialogs/weekly-review-dialog/weekly-review-dialog';
import { WeeklyAnalysisFacade } from '../../lib/weekly-analysis.facade';
import { WeeklyCheckInFacade } from '../../lib/weekly-check-in.facade';
import { addLocalDays, DAYS_PER_WEEK, formatWeekRange } from '../../lib/weekly-dates';
import type { WeeklyGoal } from '../../models/weekly-goal.data';
import { WEEKLY_CHECK_IN_TOUR } from './weekly-check-in-tour';
import { WeeklyDaysComponent } from './weekly-days';
import { WeeklyGoalContentComponent } from './weekly-goal-content';
import { WeeklyOverviewComponent } from './weekly-overview';

@Component({
    selector: 'fd-weekly-check-in-page',
    imports: [
        TranslatePipe,
        WeeklyAnalysisComponent,
        WeeklyGoalContentComponent,
        WeeklyOverviewComponent,
        WeeklyDaysComponent,
        PageSkeletonComponent,
        SkeletonComponent,
        NgTemplateOutlet,
        FdUiHintDirective,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FdUiWeekPickerComponent,
        PageHeaderComponent,
        PageBodyComponent,
        ErrorStateComponent,
        FdPageContainerDirective,
    ],
    templateUrl: './weekly-check-in-page.html',
    styleUrl: './weekly-check-in-page.scss',
    providers: [WeeklyCheckInFacade, WeeklyAnalysisFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeeklyCheckInPageComponent {
    protected readonly vm = inject(WeeklyCheckInFacade);
    protected readonly mobile = inject(ViewportService).isMobile;
    protected readonly analysis = inject(WeeklyAnalysisFacade);
    private readonly dialogService = inject(FdUiDialogService);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);

    private readonly route = inject(ActivatedRoute, { optional: true });
    private readonly router = inject(Router, { optional: true });
    private readonly followLatest = signal(true);
    protected readonly language = injectCurrentLanguage();

    protected readonly weekLoading = computed(() =>
        fdUiCardLoading(this.vm.isLoading() || this.vm.isRefreshing(), this.vm.thisWeek() !== undefined),
    );
    protected readonly showReport = computed(() => this.vm.isLoading() || this.vm.thisWeek() !== undefined);

    public constructor() {
        this.route?.queryParamMap.pipe(takeUntilDestroyed()).subscribe(params => {
            const start = params.get('weekStart');
            const date = parseLocalDateInputValue(start);
            const valid = date?.getDay() === 1 && date <= this.vm.today() && formatDateInputValue(date) === start;
            this.followLatest.set(!valid && !params.has('analysisId'));
            this.vm.selectedWeek.set(valid ? date : this.previousWeek());
        });
        effect(() => {
            if (this.followLatest()) {
                this.vm.selectedWeek.set(this.previousWeek());
            }
        });
        this.vm.initialize();
    }

    private previousWeek(): Date {
        return addLocalDays(this.vm.currentWeekStart(), -DAYS_PER_WEEK);
    }

    protected selectStart(start: CalendarDate): void {
        const date = parseLocalDateInputValue(start);
        if (date !== null) {
            this.selectWeek(date);
        }
    }
    protected selectWeek(date: Date): void {
        this.followLatest.set(false);
        this.vm.selectedWeek.set(date);
        void this.router?.navigate([], {
            relativeTo: this.route,
            queryParams: { weekStart: formatDateInputValue(date), analysisId: null },
            queryParamsHandling: 'merge',
            replaceUrl: true,
        });
    }

    protected startWeeklyCheckInTour(force = true): void {
        if (this.vm.isLoading() || this.vm.thisWeek() === undefined) {
            return;
        }
        this.tourService.start(this.localizedTour.build(WEEKLY_CHECK_IN_TOUR), { force });
    }

    private cannotEditGoal(selected: boolean): boolean {
        const vm = this.vm;
        return selected
            ? vm.isSelectedWeekPast() || vm.hasSelectedWeekGoalError() || vm.isSelectedWeekGoalLoading()
            : vm.isGoalPeriodClosed() || vm.hasGoalError() || vm.isGoalLoading();
    }
    protected openGoalDialog(selected = false): void {
        const vm = this.vm;
        if (this.cannotEditGoal(selected)) {
            return;
        }
        this.dialogService.open<WeeklyGoalDialogComponent, WeeklyGoalDialogData, WeeklyGoal | null>(WeeklyGoalDialogComponent, {
            preset: 'form',
            data: {
                titleKey: 'WEEKLY_CHECK_IN.PAGE.DATED_GOAL',
                period: formatWeekRange(selected ? vm.selectedWeek() : vm.goalWeekStart(), this.language()),
                weekStart: selected ? vm.selectedWeekStartIso() : vm.goalWeekStartIso(),
                timeZoneId: vm.zone(),
                goal: selected ? vm.selectedWeekGoal() : vm.weeklyGoal(),
                suggestedDays: vm.review()?.focusTarget,
                saveGoalAsync: async payload => vm.saveGoalAsync(payload),
            },
        });
    }

    protected openDetailedReport(): void {
        const week = this.vm.thisWeek();
        const review = this.vm.review();
        if (week === undefined || review === null) {
            return;
        }
        this.dialogService.open<WeeklyReviewDialogComponent, WeeklyReviewDialogData>(WeeklyReviewDialogComponent, {
            preset: 'detail',
            data: { review, week, goal: this.vm.selectedWeekGoal(), period: formatWeekRange(this.vm.selectedWeek(), this.language()) },
        });
    }
}

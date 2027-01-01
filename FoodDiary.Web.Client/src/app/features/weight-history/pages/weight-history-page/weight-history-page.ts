import { NgTemplateOutlet } from '@angular/common';
import {
    booleanAttribute,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    input,
    linkedSignal,
    untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiCardComponent, FdUiCardContentDirective, fdUiCardLoading, FdUiCardSkeletonDirective, FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { take } from 'rxjs';

import {
    ConfirmDeleteDialogComponent,
    type ConfirmDeleteDialogData,
} from '../../../../components/shared/confirm-delete-dialog/confirm-delete-dialog';
import { MeasurementHistoryCalendarComponent } from '../../../../components/shared/measurement-history-calendar/measurement-history-calendar';
import { MeasurementHistoryChartComponent } from '../../../../components/shared/measurement-history-chart/measurement-history-chart';
import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { NavigationService } from '../../../../services/navigation.service';
import { connectDevelopmentScreen } from '../../../../shared/development/development-tools';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { resolveAppLocale } from '../../../../shared/lib/locale.constants';
import { formatMeasurementDateLabel, measurementDateInputValue, toMeasurementDateIso } from '../../../../shared/lib/measurement-date.utils';
import { MeasurementUnitPipe, MeasurementValuePipe } from '../../../../shared/measurements/measurement-display.pipe';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import type { WeightEntry } from '../../../../shared/models/weight-entry.data';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { WeightHistoryOverviewCardComponent } from '../../components/weight-history-overview-card/weight-history-overview-card';
import { WeightGoalHistoryDialogComponent } from '../../dialogs/weight-goal-history-dialog/weight-goal-history-dialog';
import {
    WeightHistoryEntriesDialogComponent,
    type WeightHistoryEntriesDialogData,
    type WeightHistoryEntriesDialogResult,
} from '../../dialogs/weight-history-entries-dialog/weight-history-entries-dialog';
import { WeightHistoryEntryDialogComponent } from '../../dialogs/weight-history-entry-dialog/weight-history-entry-dialog';
import { WeightHistoryGoalDialogComponent } from '../../dialogs/weight-history-goal-dialog/weight-history-goal-dialog';
import { WeightHistoryFacade } from '../../lib/weight-history.facade';
import { WEIGHT_HISTORY_TOUR } from './weight-history-tour';

@Component({
    selector: 'fd-weight-history-page',
    imports: [
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        MeasurementUnitPipe,
        MeasurementValuePipe,
        TranslatePipe,
        LocalizedNumberPipe,
        FdUiHintDirective,
        NgTemplateOutlet,
        PageSkeletonComponent,
        FdUiButtonComponent,
        PageHeaderComponent,
        PageBodyComponent,
        FdPageContainerDirective,
        MeasurementHistoryChartComponent,
        MeasurementHistoryCalendarComponent,
        WeightHistoryOverviewCardComponent,
    ],
    templateUrl: './weight-history-page.html',
    styleUrl: './weight-history-page.scss',
    providers: [WeightHistoryFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeightHistoryPageComponent {
    protected readonly measurements = inject(MeasurementSystemService);
    private readonly navigationService = inject(NavigationService);
    protected readonly facade = inject(WeightHistoryFacade);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    private readonly viewportService = inject(ViewportService);
    private readonly dialogService = inject(FdUiDialogService);
    private readonly translateService = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly router = inject(Router);
    private readonly route = inject(ActivatedRoute);

    private readonly measurementProviders = [
        { provide: WeightHistoryFacade, useValue: this.facade },
        { provide: CurrentLocalDayService, useValue: { today: this.facade.todayDate } },
    ];

    public readonly addEntry = input(false, { transform: booleanAttribute });

    protected readonly locale = injectCurrentLanguage();

    protected readonly latestWeight = this.facade.latestWeight;
    protected readonly desiredWeightKg = this.facade.desiredWeightKg;
    protected readonly isMobileView = this.viewportService.isMobile;
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.facade.isLoading(), this.facade.hasPage()));
    protected readonly chartLoading = computed(() =>
        fdUiCardLoading(this.facade.isLoading() || this.facade.isSummaryLoading(), this.facade.hasPage()),
    );
    protected readonly calendarLoading = computed(() =>
        fdUiCardLoading(this.facade.isLoading() || this.facade.calendarLoading(), this.facade.hasPage()),
    );
    protected readonly highlightedDate = linkedSignal({
        source: this.facade.currentRange,
        computation: (): string | null => null,
    });

    public constructor() {
        connectDevelopmentScreen({
            kind: 'weight-history',
            read: () => ({
                range: this.facade.currentRange(),
                loading: this.facade.isLoading(),
                error: this.facade.pageLoadError(),
                entries: this.facade.entries().map(entry => ({ id: entry.id, date: entry.date })),
            }),
            openDraft: () => {
                this.openEntryDialog();
            },
        });
        this.facade.initialize(this.route.snapshot.queryParamMap.get('date'));
        effect(() => {
            if (this.addEntry()) {
                untracked(() => {
                    this.openEntryDialog();
                    // Consume the one-time action so reload/back does not reopen the editor.
                    void this.router.navigate([], {
                        relativeTo: this.route,
                        queryParams: { addEntry: null },
                        queryParamsHandling: 'merge',
                        replaceUrl: true,
                    });
                });
            }
        });
    }

    protected navigateBack(): void {
        void this.navigationService.navigateToHomeAsync();
    }

    protected startEdit(entry: WeightEntry): void {
        this.openEntryDialog(undefined, entry);
    }

    protected selectDate(date: string): void {
        if (
            date > this.facade.today() ||
            toMeasurementDateIso(date) === null ||
            this.facade.calendarLoading() ||
            this.facade.calendarError()
        ) {
            return;
        }
        const entry = this.facade.calendarEntries().find(item => measurementDateInputValue(item.date) === date);
        this.openEntryDialog(date, entry);
    }

    protected deleteEntry(entry: WeightEntry): void {
        const date = formatMeasurementDateLabel(entry.date, resolveAppLocale(this.locale()));
        const data: ConfirmDeleteDialogData = {
            title: this.translateService.instant('WEIGHT_HISTORY.DELETE_CONFIRM_TITLE'),
            message: this.translateService.instant('WEIGHT_HISTORY.DELETE_CONFIRM_MESSAGE', { date }),
        };
        this.dialogService
            .open<ConfirmDeleteDialogComponent, ConfirmDeleteDialogData, boolean>(ConfirmDeleteDialogComponent, { size: 'sm', data })
            .afterClosed()
            .pipe(take(1), takeUntilDestroyed(this.destroyRef))
            .subscribe(confirmed => {
                if (confirmed === true) {
                    this.facade.deleteEntry(entry);
                }
            });
    }

    protected openGoalDialog(): void {
        this.facade.resetDesiredWeightDraft();
        this.dialogService
            .open<WeightHistoryGoalDialogComponent, void, 'history'>(WeightHistoryGoalDialogComponent, {
                size: 'sm',
                autoFocus: 'fd-ui-input input',
                preset: 'form',
                providers: [{ provide: WeightHistoryFacade, useValue: this.facade }],
            })
            .afterClosed()
            .pipe(take(1), takeUntilDestroyed(this.destroyRef))
            .subscribe(result => {
                if (result === 'history') {
                    this.openGoalHistoryDialog();
                }
            });
    }

    protected openGoalHistoryDialog(): void {
        this.dialogService.open(WeightGoalHistoryDialogComponent, {
            size: 'md',
            preset: 'form',
            providers: [{ provide: WeightHistoryFacade, useValue: this.facade }],
        });
    }

    protected openEntryDialog(date?: string, entry?: WeightEntry): void {
        if (entry !== undefined) {
            this.facade.startEdit(entry);
        } else {
            this.facade.startAdd(date);
        }
        this.dialogService
            .open<WeightHistoryEntryDialogComponent, void, 'remove'>(WeightHistoryEntryDialogComponent, {
                size: 'sm',
                autoFocus: 'fd-ui-input input',
                preset: 'form',
                providers: this.measurementProviders,
            })
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(result => {
                if (this.facade.isEditing()) {
                    this.facade.cancelEdit();
                }
                if (entry !== undefined && result === 'remove') {
                    this.deleteEntry(entry);
                }
            });
    }

    protected openEntriesDialog(): void {
        this.dialogService
            .open<WeightHistoryEntriesDialogComponent, WeightHistoryEntriesDialogData, WeightHistoryEntriesDialogResult>(
                WeightHistoryEntriesDialogComponent,
                {
                    data: {
                        currentWeight: this.latestWeight(),
                        desiredWeightKg: this.desiredWeightKg(),
                    },
                    providers: this.measurementProviders,
                    preset: 'form',
                },
            )
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(result => {
                if (result?.action === 'edit') {
                    this.startEdit(result.entry);
                } else if (result?.action === 'remove') {
                    this.deleteEntry(result.entry);
                }
            });
    }

    protected showLatestMeasurement(): void {
        this.facade.showLatestMeasurement();
    }

    protected changeRange(value: string): void {
        this.facade.changeRange(value);
    }

    protected startWeightHistoryTour(force = true): void {
        this.tourService.start(this.localizedTour.build(WEIGHT_HISTORY_TOUR), { force });
    }
}

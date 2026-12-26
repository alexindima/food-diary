import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    type ElementRef,
    inject,
    linkedSignal,
    signal,
    type Type,
    untracked,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormField } from '@angular/forms/signals';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiCheckboxComponent } from 'fd-ui-kit/checkbox/fd-ui-checkbox';
import { FdUiDateInputComponent } from 'fd-ui-kit/date-input/fd-ui-date-input';
import { FdUiConfirmDialogComponent } from 'fd-ui-kit/dialog/fd-ui-confirm-dialog';
import { type FdUiDialogConfig, FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiInlineAlertComponent } from 'fd-ui-kit/inline-alert/fd-ui-inline-alert';
import { FdUiSelectComponent, type FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';
import { FdUiTextareaComponent } from 'fd-ui-kit/textarea/fd-ui-textarea';
import { filter, finalize, type Observable } from 'rxjs';

import { PageBodyComponent } from '../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../components/shared/page-header/page-header';
import { connectDevelopmentScreen, DevelopmentToolError } from '../../../shared/development/development-tools';
import { formatDateInputValue, parseLocalDateInputValue } from '../../../shared/lib/local-date.utils';
import { resolveAppLocale } from '../../../shared/lib/locale.constants';
import {
    CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
    CYCLE_FACTOR_TYPE_LACTATION,
    CYCLE_FACTOR_TYPE_NO_PERIOD,
    CYCLE_FACTOR_TYPE_NON_HORMONAL_CONTRACEPTION,
    CYCLE_FACTOR_TYPE_PERIMENOPAUSE,
    CYCLE_FACTOR_TYPE_POSTPARTUM,
    CYCLE_FACTOR_TYPE_PREGNANCY,
    CYCLE_REPRODUCTIVE_STATE_CYCLING,
    CYCLE_REPRODUCTIVE_STATE_LACTATION,
    CYCLE_REPRODUCTIVE_STATE_NO_PERIOD,
    CYCLE_REPRODUCTIVE_STATE_PERIMENOPAUSE,
    CYCLE_REPRODUCTIVE_STATE_POSTPARTUM,
    CYCLE_REPRODUCTIVE_STATE_PREGNANCY,
    CYCLE_TRACKING_GOAL_PERIOD_AWARENESS,
    CYCLE_TRACKING_GOAL_SYMPTOM_AWARENESS,
    CYCLE_TRACKING_GOAL_TRYING_TO_CONCEIVE,
    type CycleFactorType,
    type CycleReproductiveState,
    type CycleTrackingGoal,
    OVULATION_TEST_RESULT_NEGATIVE,
    OVULATION_TEST_RESULT_POSITIVE,
    OVULATION_TEST_RESULT_UNKNOWN,
    type OvulationTestResult,
} from '../../../shared/models/cycle.data';
import type { CycleFactorId, CycleProfileId, MenstrualEpisodeId } from '../../../shared/models/semantics/entity-id';
import { LocalizedTourDefinitionService } from '../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../shared/ui/layout/page-container.directive';
import { scrollElementIntoView } from '../../../shared/ui/scroll/scroll-element-into-view';
import { CycleExportDialogComponent, type CycleExportSelection } from '../dialogs/cycle-export-dialog/cycle-export-dialog';
import { CycleDayFacade } from '../lib/cycle-day.facade';
import { CycleEpisodeFacade } from '../lib/cycle-episode.facade';
import { CycleExportFacade } from '../lib/cycle-export.facade';
import { defaultCycleExportRange } from '../lib/cycle-export-range';
import { CycleFactorFacade } from '../lib/cycle-factor.facade';
import { CycleSettingsFacade } from '../lib/cycle-settings.facade';
import { CycleTrackingFacade } from '../lib/cycle-tracking.facade';
import { toCycleDateKey } from '../lib/cycle-tracking.mapper';
import { CycleTrackingStateFacade } from '../lib/cycle-tracking-state.facade';
import { CycleCalendarCardComponent } from './cycle-calendar-card/cycle-calendar-card';
import { CycleDayEditorDrawerComponent } from './cycle-day-editor-drawer/cycle-day-editor-drawer';
import { CycleDaysCardComponent } from './cycle-days-card/cycle-days-card';
import { CycleEpisodeHistoryComponent } from './cycle-episode-history/cycle-episode-history';
import { CycleFactorListComponent } from './cycle-factor-list/cycle-factor-list';
import { CycleNutritionSummaryCardComponent } from './cycle-nutrition-summary-card/cycle-nutrition-summary-card';
import { CycleObservationsCardComponent } from './cycle-observations-card/cycle-observations-card';
import { CycleOverviewCardComponent } from './cycle-overview-card/cycle-overview-card';
import { CyclePredictionCardComponent } from './cycle-prediction-card/cycle-prediction-card';
import { CycleSettingsDrawerComponent } from './cycle-settings-drawer/cycle-settings-drawer';
import {
    buildCycleDayItems,
    buildCycleFactorItems,
    buildCycleNutritionSummaryView,
    buildCycleObservationsView,
    buildCycleOverviewView,
    buildCyclePredictionView,
    confirmedPeriodLabel,
} from './cycle-tracking-page-lib/cycle-tracking-page.mapper';
import { CYCLE_TRACKING_TOUR } from './cycle-tracking-page-lib/cycle-tracking-tour';

const RECENT_DAY_LIMIT = 5;

@Component({
    selector: 'fd-cycle-tracking-page',
    imports: [
        TranslatePipe,
        PageHeaderComponent,
        PageBodyComponent,
        FdPageContainerDirective,
        FormField,
        FdUiFormDirective,
        FdUiHintDirective,
        CyclePredictionCardComponent,
        CycleObservationsCardComponent,
        CycleEpisodeHistoryComponent,
        FdUiCardComponent,
        FdUiButtonComponent,
        FdUiSelectComponent,
        FdUiTextareaComponent,
        FdUiDateInputComponent,
        FdUiCheckboxComponent,
        FdUiFormErrorComponent,
        FdUiInlineAlertComponent,
        CycleOverviewCardComponent,
        CycleCalendarCardComponent,
        CycleDaysCardComponent,
        CycleDayEditorDrawerComponent,
        CycleSettingsDrawerComponent,
        CycleFactorListComponent,
        CycleNutritionSummaryCardComponent,
    ],
    templateUrl: './cycle-tracking-page.html',
    styleUrl: './cycle-tracking-page.scss',
    providers: [
        CycleTrackingFacade,
        CycleTrackingStateFacade,
        CycleSettingsFacade,
        CycleDayFacade,
        CycleFactorFacade,
        CycleEpisodeFacade,
        CycleExportFacade,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleTrackingPageComponent {
    private readonly facade = inject(CycleTrackingFacade);
    private readonly route = inject(ActivatedRoute);
    private readonly translateService = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    private readonly dialogService = inject(FdUiDialogService);

    protected readonly today = this.facade.today;
    private readonly episodeHistory = viewChild<ElementRef<HTMLDetailsElement>>('episodeHistory');
    private readonly languageChange = toSignal(this.translateService.onLangChange);
    private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
    private readonly cycleProfileId = computed(() => this.facade.cycle()?.id);
    protected readonly isDayEditorOpen = linkedSignal({
        source: this.cycleProfileId,
        computation: () => false,
    });
    protected readonly isSettingsOpen = linkedSignal({
        source: this.cycleProfileId,
        computation: () => false,
    });
    protected readonly isHistoryExpanded = signal(false);

    protected readonly isLoading = this.facade.isLoading;
    protected readonly loadError = this.facade.loadError;
    protected readonly showCycleSetup = computed(() => this.cycle() === null && !this.isLoading() && this.loadError() === null);
    protected readonly isSavingCycle = this.facade.isSavingCycle;
    protected readonly createError = this.facade.createError;
    protected readonly settingsError = this.facade.settingsError;
    protected readonly isSavingSettings = this.facade.isSavingSettings;
    protected readonly isDeletingCycle = this.facade.isDeletingCycle;
    protected readonly isSavingDay = this.facade.isSavingDay;
    protected readonly dayError = this.facade.dayError;
    protected readonly isSavingFactor = this.facade.isSavingFactor;
    protected readonly isProfileMutationPending = this.facade.isProfileMutationPending;
    protected readonly isExportingCycle = this.facade.isExportingCycle;
    protected readonly exportError = this.facade.exportError;
    protected readonly periodStartError = this.facade.periodStartError;
    protected readonly confirmingPeriodStartDate = this.facade.confirmingPeriodStartDate;
    protected readonly dayClearError = this.facade.dayClearError;
    protected readonly clearingDayDate = this.facade.clearingDayDate;
    protected readonly editingDayDate = this.facade.editingDayDate;
    protected readonly editingFactorId = this.facade.editingFactorId;
    protected readonly isLoadingNutritionSummary = this.facade.isLoadingNutritionSummary;
    protected readonly cycle = this.facade.cycle;
    protected readonly nutritionSummary = this.facade.nutritionSummary;
    protected readonly nutritionError = this.facade.nutritionError;
    protected readonly startCycleForm = this.facade.startCycleForm;
    protected readonly cycleConsentError = computed(() => {
        const field = this.startCycleForm.cycleTrackingConsentGranted();
        return field.invalid() && field.touched() ? 'CYCLE_TRACKING.CONSENT_REQUIRED' : null;
    });
    protected readonly settingsForm = this.facade.settingsForm;
    protected readonly dayForm = this.facade.dayForm;
    protected readonly factorForm = this.facade.factorForm;
    protected readonly factorError = this.facade.factorError;
    protected readonly factorNotesError = computed(() => {
        const field = this.factorForm.notes();
        return field.touched() && field.errors().some(error => error.kind === 'notesTooLong')
            ? 'CYCLE_TRACKING.FACTOR_NOTES_TOO_LONG'
            : null;
    });
    protected readonly factorEndDateError = computed(() => {
        const field = this.factorForm.endDate();
        return field.touched() && field.errors().some(error => error.kind === 'dateOrder') ? 'CYCLE_TRACKING.FACTOR_DATE_ORDER' : null;
    });
    protected readonly episodeForm = this.facade.episodeForm;
    protected readonly predictions = this.facade.predictions;
    protected readonly bleedingEntries = this.facade.bleedingEntries;
    protected readonly symptoms = this.facade.symptoms;
    protected readonly factors = this.facade.factors;
    protected readonly fertilitySignals = this.facade.fertilitySignals;
    protected readonly appLocale = computed(() => {
        this.languageChange();
        return resolveAppLocale(this.translateService.getCurrentLang());
    });
    protected readonly fertilityConsentGranted = this.facade.fertilityConsentGranted;
    protected readonly selectedDate = computed(() => {
        const key = this.query().get('date');
        const date = parseLocalDateInputValue(key);
        return date !== null && formatDateInputValue(date) === key && date <= this.today() ? date : null;
    });
    protected readonly overviewView = computed(() =>
        buildCycleOverviewView(this.cycle(), this.appLocale(), this.today(), this.selectedDate() ?? this.today()),
    );
    protected readonly predictionView = computed(() => buildCyclePredictionView(this.predictions(), this.appLocale(), this.today()));
    protected readonly nutritionSummaryView = computed(() => buildCycleNutritionSummaryView(this.nutritionSummary(), this.appLocale()));
    protected readonly dayItems = computed(() =>
        buildCycleDayItems(this.bleedingEntries(), this.symptoms(), this.fertilitySignals(), {
            locale: this.appLocale(),
            menstrualEpisodes: this.cycle()?.menstrualEpisodes ?? [],
            dayNotes: this.cycle()?.dayNotes ?? [],
        }),
    );
    protected readonly dayPeriod = computed(() =>
        confirmedPeriodLabel(this.cycle()?.menstrualEpisodes ?? [], this.dayForm.date().value(), this.appLocale()),
    );
    protected readonly factorItems = computed(() =>
        buildCycleFactorItems(this.factors(), this.appLocale(), formatDateInputValue(this.today())),
    );
    protected readonly observationsView = computed(() => buildCycleObservationsView(this.dayItems()));
    protected readonly hasMoreHistory = computed(() => this.dayItems().length > RECENT_DAY_LIMIT);
    protected readonly recentDayItems = computed(() =>
        this.isHistoryExpanded() ? this.dayItems() : this.dayItems().slice(0, RECENT_DAY_LIMIT),
    );
    protected readonly goalOptions = computed<Array<FdUiSelectOption<CycleTrackingGoal>>>(() => {
        this.languageChange();
        return [
            this.option(CYCLE_TRACKING_GOAL_PERIOD_AWARENESS, 'CYCLE_TRACKING.GOAL_PERIOD_AWARENESS'),
            this.option(CYCLE_TRACKING_GOAL_SYMPTOM_AWARENESS, 'CYCLE_TRACKING.GOAL_SYMPTOM_AWARENESS'),
            this.option(CYCLE_TRACKING_GOAL_TRYING_TO_CONCEIVE, 'CYCLE_TRACKING.GOAL_TRYING_TO_CONCEIVE'),
        ];
    });
    protected readonly reproductiveStateOptions = computed<Array<FdUiSelectOption<CycleReproductiveState>>>(() => {
        this.languageChange();
        return [
            this.option(CYCLE_REPRODUCTIVE_STATE_CYCLING, 'CYCLE_TRACKING.STATE_CYCLING'),
            this.option(CYCLE_REPRODUCTIVE_STATE_PREGNANCY, 'CYCLE_TRACKING.STATE_PREGNANCY'),
            this.option(CYCLE_REPRODUCTIVE_STATE_POSTPARTUM, 'CYCLE_TRACKING.STATE_POSTPARTUM'),
            this.option(CYCLE_REPRODUCTIVE_STATE_LACTATION, 'CYCLE_TRACKING.STATE_LACTATION'),
            this.option(CYCLE_REPRODUCTIVE_STATE_PERIMENOPAUSE, 'CYCLE_TRACKING.STATE_PERIMENOPAUSE'),
            this.option(CYCLE_REPRODUCTIVE_STATE_NO_PERIOD, 'CYCLE_TRACKING.STATE_NO_PERIOD'),
        ];
    });
    protected readonly ovulationTestOptions = computed<Array<FdUiSelectOption<OvulationTestResult>>>(() => {
        this.languageChange();
        return [
            this.option(OVULATION_TEST_RESULT_UNKNOWN, 'CYCLE_TRACKING.OVULATION_TEST_NONE'),
            this.option(OVULATION_TEST_RESULT_NEGATIVE, 'CYCLE_TRACKING.OVULATION_TEST_NEGATIVE'),
            this.option(OVULATION_TEST_RESULT_POSITIVE, 'CYCLE_TRACKING.OVULATION_TEST_POSITIVE'),
        ];
    });
    protected readonly factorTypeOptions = computed<Array<FdUiSelectOption<CycleFactorType>>>(() => {
        this.languageChange();
        return [
            this.option(CYCLE_FACTOR_TYPE_PREGNANCY, 'CYCLE_TRACKING.FACTOR_PREGNANCY'),
            this.option(CYCLE_FACTOR_TYPE_LACTATION, 'CYCLE_TRACKING.FACTOR_LACTATION'),
            this.option(CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION, 'CYCLE_TRACKING.FACTOR_HORMONAL_CONTRACEPTION'),
            this.option(CYCLE_FACTOR_TYPE_NON_HORMONAL_CONTRACEPTION, 'CYCLE_TRACKING.FACTOR_NON_HORMONAL_CONTRACEPTION'),
            this.option(CYCLE_FACTOR_TYPE_POSTPARTUM, 'CYCLE_TRACKING.FACTOR_POSTPARTUM'),
            this.option(CYCLE_FACTOR_TYPE_PERIMENOPAUSE, 'CYCLE_TRACKING.FACTOR_PERIMENOPAUSE'),
            this.option(CYCLE_FACTOR_TYPE_NO_PERIOD, 'CYCLE_TRACKING.FACTOR_NO_PERIOD'),
        ];
    });

    public constructor() {
        connectDevelopmentScreen({
            kind: 'cycle-tracking',
            read: () => ({
                loading: this.isLoading(),
                error: this.loadError(),
                hasCycle: this.cycle() !== null,
                settingsOpen: this.isSettingsOpen(),
                settings:
                    this.cycle() === null
                        ? null
                        : {
                              mode: this.cycle()?.mode,
                              averageCycleLength: this.cycle()?.averageCycleLength,
                              averagePeriodLength: this.cycle()?.averagePeriodLength,
                              lutealLength: this.cycle()?.lutealLength,
                          },
            }),
            isDirty: () =>
                this.startCycleForm().dirty() ||
                this.settingsForm().dirty() ||
                this.dayForm().dirty() ||
                this.factorForm().dirty() ||
                this.episodeForm().dirty(),
            openDraft: () => {
                this.openSettings();
                if (!this.isSettingsOpen()) {
                    throw new DevelopmentToolError('An idle existing cycle is required to open its settings.');
                }
            },
        });
        effect(() => {
            if (this.isDayEditorOpen()) {
                const date = this.dayForm.date().value();
                untracked(() => {
                    this.changeDayDate(date);
                });
            }
        });
        effect(() => {
            if (this.facade.daySaveRevision() > 0) {
                untracked(() => {
                    this.cancelDayEdit();
                });
            }
        });
        effect(() => {
            if (this.facade.settingsSaveRevision() > 0) {
                untracked(() => {
                    this.closeSettings();
                });
            }
        });
        effect(() => {
            this.today();
            this.facade.timeZone();
            untracked(() => {
                this.facade.initialize();
            });
        });
    }

    protected retryLoad(): void {
        this.facade.initialize();
    }

    protected retryNutritionSummary(): void {
        this.facade.retryNutritionSummary();
    }

    protected editDay(date: string, renderedProfileId: CycleProfileId): void {
        if (!this.canOpenDayEditor(renderedProfileId)) {
            return;
        }
        this.facade.editDay(date);
        this.isSettingsOpen.set(false);
        this.isDayEditorOpen.set(true);
    }

    private changeDayDate(date: string | null): void {
        const confirmChange = this.facade.requestDayChange(date);
        if (confirmChange === null) {
            return;
        }
        this.openRouteDialog(FdUiConfirmDialogComponent, {
            size: 'sm',
            data: {
                title: this.translateService.instant('CYCLE_TRACKING.SWITCH_DAY_TITLE'),
                message: this.translateService.instant('CYCLE_TRACKING.SWITCH_DAY_MESSAGE'),
                confirmLabel: this.translateService.instant('CYCLE_TRACKING.SWITCH_DAY'),
                danger: true,
            },
        }).subscribe(confirmed => {
            confirmChange(confirmed === true);
        });
    }

    protected cancelDayEdit(): void {
        if (this.isSavingDay() || this.clearingDayDate() !== null || this.confirmingPeriodStartDate() !== null) {
            return;
        }
        this.facade.cancelDayEdit();
        this.isDayEditorOpen.set(false);
    }

    protected openDayEditor(renderedProfileId: CycleProfileId): void {
        if (!this.canOpenDayEditor(renderedProfileId)) {
            return;
        }
        const overview = this.overviewView();
        if (overview !== null && (!overview.isToday || overview.hasEntry)) {
            this.editDay(overview.dateKey, renderedProfileId);
            return;
        }
        this.facade.beginDayEntry(renderedProfileId);
        this.isSettingsOpen.set(false);
        this.isDayEditorOpen.set(true);
    }

    private canOpenDayEditor(renderedProfileId: CycleProfileId): boolean {
        return this.cycleProfileId() === renderedProfileId && !this.facade.isDayMutationPending();
    }

    protected closeDayEditor(): void {
        this.cancelDayEdit();
    }

    protected openSettings(): void {
        if (
            this.isSavingSettings() ||
            this.isDeletingCycle() ||
            this.isSavingDay() ||
            this.clearingDayDate() !== null ||
            this.confirmingPeriodStartDate() !== null ||
            this.cycle() === null
        ) {
            return;
        }
        this.facade.cancelSettingsEdit();
        this.isDayEditorOpen.set(false);
        this.isSettingsOpen.set(true);
    }

    protected closeSettings(): void {
        if (this.isSavingSettings() || this.isDeletingCycle()) {
            return;
        }
        this.facade.cancelSettingsEdit();
        this.isSettingsOpen.set(false);
    }

    protected clearDay(date: string, renderedProfileId: CycleProfileId): void {
        if (this.cycleProfileId() !== renderedProfileId || this.isProfileMutationPending()) {
            return;
        }
        const item = this.dayItems().find(day => day.date === date);
        if (item?.episodeOnly === true) {
            return;
        }
        const messageKey =
            item?.confirmedPeriodLabel !== null && item?.confirmedPeriodLabel !== undefined
                ? 'CYCLE_TRACKING.CLEAR_DAY_KEEP_PERIOD_MESSAGE'
                : 'CYCLE_TRACKING.CLEAR_DAY_MESSAGE';
        this.openRouteDialog(FdUiConfirmDialogComponent, {
            size: 'sm',
            data: {
                title: this.translateService.instant('CYCLE_TRACKING.CLEAR_DAY_TITLE'),
                message: this.translateService.instant(messageKey),
                confirmLabel: this.translateService.instant('CYCLE_TRACKING.CLEAR_DAY'),
                danger: true,
            },
        })
            .pipe(filter((confirmed): confirmed is true => confirmed === true))
            .subscribe(() => {
                if (this.cycleProfileId() === renderedProfileId) {
                    this.facade.clearDay(date);
                }
            });
    }

    protected confirmPeriodStart(date: string, renderedProfileId: CycleProfileId): void {
        if (this.cycleProfileId() === renderedProfileId) {
            this.facade.confirmPeriodStart(date);
        }
    }

    protected toggleHistory(): void {
        this.isHistoryExpanded.update(isExpanded => !isExpanded);
    }

    protected openEpisodeHistory(history: HTMLDetailsElement, summary: HTMLElement): void {
        history.open = true;
        scrollElementIntoView(history);
        summary.focus();
    }

    protected deleteMenstrualEpisode(episodeId: MenstrualEpisodeId, renderedProfileId: CycleProfileId): void {
        this.openRouteDialog(FdUiConfirmDialogComponent, {
            size: 'sm',
            data: {
                title: this.translateService.instant('CYCLE_TRACKING.DELETE_EPISODE_TITLE'),
                message: this.translateService.instant('CYCLE_TRACKING.DELETE_EPISODE_MESSAGE'),
                confirmLabel: this.translateService.instant('CYCLE_TRACKING.DELETE_EPISODE'),
                danger: true,
            },
        })
            .pipe(filter((confirmed): confirmed is true => confirmed === true))
            .subscribe(() => {
                if (this.cycle()?.id === renderedProfileId) {
                    void this.facade.deleteMenstrualEpisodeAsync(episodeId);
                }
            });
    }

    protected deleteCycle(): void {
        const profileId = this.cycle()?.id;
        if (profileId === undefined || this.isSavingSettings() || this.isDeletingCycle()) {
            return;
        }
        this.openRouteDialog(FdUiConfirmDialogComponent, {
            size: 'sm',
            data: {
                title: this.translateService.instant('CYCLE_TRACKING.DELETE_CYCLE_TITLE'),
                message: this.translateService.instant('CYCLE_TRACKING.DELETE_CYCLE_MESSAGE'),
                confirmLabel: this.translateService.instant('CYCLE_TRACKING.DELETE_CYCLE'),
                danger: true,
            },
        })
            .pipe(filter((confirmed): confirmed is true => confirmed === true))
            .subscribe(() => {
                if (this.cycle()?.id === profileId) {
                    void this.facade.deleteCycleAsync();
                }
            });
    }

    protected submitFactor(renderedProfileId: CycleProfileId): void {
        if (this.cycle()?.id === renderedProfileId) {
            void this.facade.submitFactorAsync();
        }
    }

    protected editFactor(factorId: CycleFactorId): void {
        this.facade.editFactor(factorId);
    }

    protected cancelFactorEdit(): void {
        this.facade.cancelFactorEdit();
    }

    protected endFactorToday(factorId: CycleFactorId): void {
        this.facade.endFactorToday(factorId);
    }

    protected exportCycle(): void {
        this.openExportDialog(false);
    }

    protected exportSensitiveCycle(): void {
        this.openExportDialog(true);
    }

    private openExportDialog(sensitive: boolean): void {
        const cycle = this.cycle();
        if (cycle === null || this.isExportingCycle()) {
            return;
        }
        const today = formatDateInputValue(this.today());
        this.openRouteDialog(CycleExportDialogComponent, {
            preset: 'form',
            data: { sensitive, today, ...defaultCycleExportRange(toCycleDateKey(cycle.trackingStartDate), today) },
        })
            .pipe(
                filter(
                    (selection): selection is CycleExportSelection =>
                        selection !== null && typeof selection === 'object' && 'dateFrom' in selection,
                ),
            )
            .subscribe(selection => {
                if (selection.currentPassword === undefined) {
                    this.facade.exportCycle(selection);
                } else {
                    this.facade.exportSensitiveCycle(selection.currentPassword, selection);
                }
            });
    }

    private openRouteDialog<T, D, R>(component: Type<T>, config: FdUiDialogConfig<D>): Observable<R | undefined> {
        const dialog = this.dialogService.open<T, D, R>(component, config);
        const unregisterClose = this.destroyRef.onDestroy(() => {
            dialog.close();
        });
        return dialog.afterClosed().pipe(takeUntilDestroyed(this.destroyRef), finalize(unregisterClose));
    }

    protected startCycleTrackingTour(force = true): void {
        const details = this.episodeHistory()?.nativeElement;
        if (details !== undefined) {
            details.open = true;
        }
        this.tourService.start(this.localizedTour.build(CYCLE_TRACKING_TOUR), { force });
    }

    private option<T>(value: T, labelKey: string): FdUiSelectOption<T> {
        return {
            value,
            label: this.translateService.instant(labelKey),
        };
    }
}

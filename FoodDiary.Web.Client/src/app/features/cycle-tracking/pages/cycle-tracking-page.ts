import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    linkedSignal,
    type TemplateRef,
    type Type,
    untracked,
    viewChild,
    ViewContainerRef,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiCardComponent, FdUiCardContentDirective, fdUiCardLoading, FdUiCardSkeletonDirective, FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiConfirmDialogComponent } from 'fd-ui-kit/dialog/fd-ui-confirm-dialog';
import { type FdUiDialogConfig, FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import type { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiEmptyStateComponent } from 'fd-ui-kit/empty-state/fd-ui-empty-state';
import type { FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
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
    type MenstrualEpisode,
    OVULATION_TEST_RESULT_NEGATIVE,
    OVULATION_TEST_RESULT_POSITIVE,
    OVULATION_TEST_RESULT_UNKNOWN,
    type OvulationTestResult,
} from '../../../shared/models/cycle.data';
import type { CycleProfileId, MenstrualEpisodeId } from '../../../shared/models/semantics/entity-id';
import { CurrentLocalDayService } from '../../../shared/platform/current-local-day.service';
import { ViewportService } from '../../../shared/platform/viewport.service';
import { LocalizedTourDefinitionService } from '../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../shared/ui/layout/page-container.directive';
import { CycleSetupComponent } from '../components/cycle-setup/cycle-setup';
import { CycleDayEditorDialogComponent } from '../dialogs/cycle-day-editor-dialog/cycle-day-editor-dialog';
import { CycleJournalDialogComponent } from '../dialogs/cycle-journal-dialog/cycle-journal-dialog';
import { CycleSettingsDialogComponent } from '../dialogs/cycle-settings-dialog/cycle-settings-dialog';
import { CycleDayFacade } from '../lib/cycle-day.facade';
import { CycleEpisodeFacade } from '../lib/cycle-episode.facade';
import { CycleFactorFacade } from '../lib/cycle-factor.facade';
import { CycleSettingsFacade } from '../lib/cycle-settings.facade';
import { CycleTrackingFacade } from '../lib/cycle-tracking.facade';
import { CycleTrackingStateFacade } from '../lib/cycle-tracking-state.facade';
import { CycleCalendarCardComponent } from './cycle-calendar-card/cycle-calendar-card';
import { CycleDaysCardComponent } from './cycle-days-card/cycle-days-card';
import { CycleEpisodeHistoryComponent } from './cycle-episode-history/cycle-episode-history';
import { CycleFactorsDialogComponent } from './cycle-factor-dialog/cycle-factor-dialog';
import { CycleHistoryCardComponent } from './cycle-history-card/cycle-history-card';
import { CycleJournalHeroComponent } from './cycle-journal-hero/cycle-journal-hero';
import { CycleJournalSkeletonComponent } from './cycle-journal-skeleton/cycle-journal-skeleton';
import { CycleNutritionSummaryCardComponent } from './cycle-nutrition-summary-card/cycle-nutrition-summary-card';
import { CycleObservationsCardComponent } from './cycle-observations-card/cycle-observations-card';
import { type CyclePeriodAction, CyclePeriodEntryComponent } from './cycle-period-entry/cycle-period-entry';
import { CyclePredictionCardComponent } from './cycle-prediction-card/cycle-prediction-card';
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

@Component({
    selector: 'fd-cycle-tracking-page',
    imports: [
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        TranslatePipe,
        PageHeaderComponent,
        PageBodyComponent,
        CycleJournalSkeletonComponent,
        CycleHistoryCardComponent,
        CycleJournalHeroComponent,
        CyclePeriodEntryComponent,
        FdPageContainerDirective,
        FdUiHintDirective,
        FdUiDialogFooterDirective,
        FdUiEmptyStateComponent,
        CycleJournalDialogComponent,
        CyclePredictionCardComponent,
        CycleObservationsCardComponent,
        CycleEpisodeHistoryComponent,
        FdUiButtonComponent,
        CycleSetupComponent,
        CycleCalendarCardComponent,
        CycleDaysCardComponent,
        CycleDayEditorDialogComponent,
        CycleSettingsDialogComponent,
        CycleFactorsDialogComponent,
        CycleNutritionSummaryCardComponent,
    ],
    templateUrl: './cycle-tracking-page.html',
    styleUrl: './cycle-tracking-page.scss',
    providers: [CycleTrackingFacade, CycleTrackingStateFacade, CycleSettingsFacade, CycleDayFacade, CycleFactorFacade, CycleEpisodeFacade],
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
    private readonly toasts = inject(FdUiToastService);
    private readonly viewport = inject(ViewportService);

    private readonly viewContainerRef = inject(ViewContainerRef);
    protected readonly today = this.facade.today;
    private readonly calendarProviders = [{ provide: CurrentLocalDayService, useValue: { today: this.today } }];
    private readonly dayEditor = viewChild.required<TemplateRef<unknown>>('dayEditor');
    private readonly settingsDialog = viewChild.required<TemplateRef<unknown>>('settingsDialog');
    private readonly panelToasts = viewChild(CycleJournalDialogComponent, { read: FdUiToastService });
    private readonly factorsView = viewChild(CycleFactorsDialogComponent);
    private readonly journalToasts = computed(() => this.panelToasts() ?? this.factorsView()?.journalToasts());
    private readonly historyDialog = viewChild<TemplateRef<unknown>>('historyDialog');
    protected readonly factorsDialog = viewChild<TemplateRef<unknown>>('factorsDialog');
    private readonly periodDialog = viewChild<TemplateRef<unknown>>('periodDialog');
    private panel?: FdUiDialogRef;
    private discardDialog?: FdUiDialogRef<FdUiConfirmDialogComponent>;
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
    protected readonly periodAction = linkedSignal<CycleProfileId | undefined, CyclePeriodAction | null>({
        source: this.cycleProfileId,
        computation: () => null,
    });
    protected readonly cardLoading = computed(() =>
        fdUiCardLoading(this.isLoading(), this.facade.hasProfileResult() || this.cycle() !== null),
    );

    protected readonly isLoading = this.facade.isLoading;
    protected readonly loadError = this.facade.loadError;
    protected readonly loadToastDismissed = linkedSignal({ source: this.loadError, computation: () => false });
    protected readonly showCycleSetup = computed(
        () => this.cycle() === null && this.cardLoading() !== 'initial' && this.loadError() === null,
    );
    protected readonly isSavingCycle = this.facade.isSavingCycle;
    protected readonly createError = this.facade.createError;
    protected readonly settingsError = this.facade.settingsError;
    protected readonly isSavingSettings = this.facade.isSavingSettings;
    protected readonly isSavingDay = this.facade.isSavingDay;
    protected readonly dayError = this.facade.dayError;
    protected readonly isSavingFactor = this.facade.isSavingFactor;
    protected readonly isEpisodeBusy = this.facade.isEpisodeBusy;
    protected readonly nutritionConsentRevoked = this.facade.nutritionConsentRevoked;
    protected readonly isProfileMutationPending = this.facade.isProfileMutationPending;
    protected readonly settingsPending = computed(() => this.isSavingSettings() || this.facade.isDayMutationPending());
    protected readonly periodStartError = this.facade.periodStartError;
    protected readonly confirmingPeriodStartDate = this.facade.confirmingPeriodStartDate;
    protected readonly dayClearError = this.facade.dayClearError;
    protected readonly clearingDayDate = this.facade.clearingDayDate;
    protected readonly editingDayDate = this.facade.editingDayDate;
    protected readonly nutritionLoading = computed(() =>
        fdUiCardLoading(this.facade.isLoadingNutritionSummary(), this.facade.hasNutritionResult() || this.nutritionConsentRevoked()),
    );
    protected readonly cycle = this.facade.cycle;
    protected readonly nutritionSummary = this.facade.nutritionSummary;
    protected readonly nutritionError = this.facade.nutritionError;
    protected readonly startCycleForm = this.facade.startCycleForm;
    protected readonly settingsForm = this.facade.settingsForm;
    protected readonly dayForm = this.facade.dayForm;
    protected readonly factorForm = this.facade.factorForm;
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
    protected readonly selectedDate = linkedSignal(() => {
        this.cycleProfileId();
        const key = this.query().get('date');
        const date = parseLocalDateInputValue(key);
        return date !== null && formatDateInputValue(date) === key && date <= this.today() ? date : null;
    });
    protected readonly todayOverview = computed(() => buildCycleOverviewView(this.cycle(), this.appLocale(), this.today()));
    protected readonly journal = computed(() => {
        const cycle = this.cycle();
        const today = this.todayOverview();
        return cycle !== null && today !== null ? { cycle, today } : null;
    });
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
    protected readonly canStartPeriodFromDay = computed(() => {
        const date = this.dayForm.date().value();
        return (
            this.journalToasts() === undefined &&
            this.dayPeriod() === null &&
            date !== null &&
            this.dayForm.date().valid() &&
            date < formatDateInputValue(this.today())
        );
    });
    protected readonly factorItems = computed(() =>
        buildCycleFactorItems(this.factors(), this.appLocale(), formatDateInputValue(this.today())),
    );
    protected readonly observationsView = computed(() => buildCycleObservationsView(this.dayItems()));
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
        this.watchLoadErrors();
        effect(onCleanup => {
            this.cycleProfileId();
            onCleanup(() => {
                this.discardDialog?.close();
                this.closePanel();
            });
        });
        effect(onCleanup => {
            if (this.isDayEditorOpen()) {
                onCleanup(untracked(() => this.presentEditor('day')));
            } else if (this.isSettingsOpen()) {
                onCleanup(untracked(() => this.presentEditor('settings')));
            }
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
                    this.closeDayEditor();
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

    private watchLoadErrors(): void {
        effect(onCleanup => {
            const error = this.loadError();
            if (error !== null && !this.loadToastDismissed()) {
                this.languageChange();
                const journal = this.journalToasts();
                const aboveJournal = journal !== undefined && this.viewport.isMobile();
                onCleanup(untracked(() => this.showLoadError(journal ?? this.toasts, error, aboveJournal)));
            }
        });
    }

    private showLoadError(host: FdUiToastService, error: string, aboveJournal: boolean): () => void {
        const toast = host.error(this.translateService.instant(error), {
            action: this.translateService.instant('CYCLE_TRACKING.RETRY_LOAD'),
            verticalPosition: aboveJournal ? 'top' : 'bottom',
        });
        const action = toast.onAction().subscribe(() => {
            this.retryLoad();
        });
        const dismissal = toast.afterDismissed().subscribe(({ dismissedByAction }) => {
            if (!dismissedByAction) {
                this.loadToastDismissed.set(true);
            }
        });
        return () => {
            action.unsubscribe();
            dismissal.unsubscribe();
            toast.dismiss();
        };
    }

    protected retryLoad(): void {
        this.facade.initialize();
    }

    protected retryNutritionSummary(): void {
        this.facade.retryNutritionSummary();
    }

    protected openCalendarDay(date: string, profileId: CycleProfileId): void {
        const selected = parseLocalDateInputValue(date);
        if (
            selected === null ||
            !this.canOpenDayEditor(profileId) ||
            this.isProfileMutationPending() ||
            formatDateInputValue(selected) !== date ||
            selected > this.today()
        ) {
            return;
        }
        if (date === this.todayOverview()?.dateKey) {
            this.logToday(profileId);
            return;
        }
        this.selectedDate.set(selected);
        this.editDay(date, profileId);
    }

    protected startPeriodFromDay(): void {
        const profileId = this.cycleProfileId();
        if (profileId !== undefined && this.canStartPeriodFromDay()) {
            this.showPeriodEntry(profileId, this.dayForm.date().value());
        }
    }

    protected showPeriodEntry(profileId: CycleProfileId, date: string | null, episode: MenstrualEpisode | null = null): void {
        if (this.cycleProfileId() !== profileId || this.isProfileMutationPending()) {
            return;
        }
        this.periodAction.set({ profileId, date, episode });
        this.openPanel(this.periodDialog(), episode === null ? 'CYCLE_JOURNAL.START' : 'CYCLE_JOURNAL.END', 'sm');
    }

    protected finishPeriodEntry(date: string): void {
        this.closePanel();
        this.selectedDate.set(parseLocalDateInputValue(date));
    }

    protected showHistory(): void {
        if (this.panel !== undefined) {
            const profileId = this.cycleProfileId();
            this.panel
                .afterClosed()
                .pipe(takeUntilDestroyed(this.destroyRef))
                .subscribe(() => {
                    if (this.cycleProfileId() === profileId) {
                        this.openPanel(this.historyDialog(), 'CYCLE_TRACKING.EPISODE_HISTORY_TITLE');
                    }
                });
            this.closePanel();
            return;
        }
        this.openPanel(this.historyDialog(), 'CYCLE_TRACKING.EPISODE_HISTORY_TITLE');
    }

    protected openPanel(template: TemplateRef<unknown> | undefined, title: string, size: 'sm' | 'md' = 'md'): void {
        if (template === undefined || this.panel !== undefined) {
            return;
        }
        const profileId = this.cycleProfileId();
        const history = template === this.historyDialog();
        const factors = template === this.factorsDialog();
        this.panel = this.dialogService.open(template, {
            preset: size === 'sm' || factors ? 'form' : 'list',
            size,
            ariaLabel: this.translateService.instant(title),
            viewContainerRef: this.viewContainerRef,
            providers: this.calendarProviders,
            closePredicate: history || factors ? this.draftClosePredicate(profileId, history) : undefined,
        });
        this.panel
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                if (this.cycleProfileId() === profileId) {
                    if (history) {
                        this.facade.cancelMenstrualEpisodeEdit();
                    } else if (factors) {
                        this.facade.cancelFactorEdit();
                    }
                }
                this.panel = undefined;
                this.periodAction.set(null);
            });
    }

    private draftClosePredicate(profileId: CycleProfileId | undefined, history: boolean): () => boolean {
        const pending = history ? this.isEpisodeBusy : this.isSavingFactor;
        const hasChanges = history ? this.facade.hasUnsavedEpisodeChanges : this.facade.hasUnsavedFactorChanges;
        let discardApproved = false;
        return () => {
            if (this.destroyRef.destroyed || this.cycleProfileId() !== profileId) {
                return true;
            }
            if (pending()) {
                return false;
            }
            if (discardApproved || !hasChanges()) {
                return true;
            }
            this.confirmDiscard(() => {
                discardApproved = true;
                this.closePanel();
            });
            return false;
        };
    }

    protected closePanel(): void {
        this.panel?.close();
    }

    protected logToday(profileId: CycleProfileId): void {
        const today = this.todayOverview();
        if (today === null || !this.canOpenDayEditor(profileId) || this.isProfileMutationPending()) {
            return;
        }
        this.selectedDate.set(null);
        if (today.hasEntry) {
            this.editDay(today.dateKey, profileId);
            return;
        }
        this.facade.beginDayEntry(profileId);
        this.isSettingsOpen.set(false);
        this.isDayEditorOpen.set(true);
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

    protected requestDayClose(): void {
        if (this.canDismissDay()) {
            this.closeDayEditor();
        }
    }

    private canDismissDay(): boolean {
        if (this.facade.isDayMutationPending()) {
            return false;
        }
        if (this.facade.hasUnsavedDayChanges()) {
            this.confirmDiscard(() => {
                this.closeDayEditor();
            });
            return false;
        }
        return true;
    }

    private closeDayEditor(): void {
        if (this.facade.isDayMutationPending()) {
            return;
        }
        this.facade.cancelDayEdit();
        this.isDayEditorOpen.set(false);
    }

    private canOpenDayEditor(renderedProfileId: CycleProfileId): boolean {
        return this.cycleProfileId() === renderedProfileId && !this.facade.isDayMutationPending();
    }

    private presentEditor(editor: 'day' | 'settings'): () => void {
        const template = editor === 'day' ? this.dayEditor() : this.settingsDialog();
        let disposing = false;
        const dialog = this.dialogService.open(template, {
            preset: 'form',
            size: editor === 'day' ? 'lg' : 'md',
            viewContainerRef: this.viewContainerRef,
            providers: this.calendarProviders,
            // A mutation can start before the dialog shell renders its dismissal lock.
            closePredicate: () => disposing || (editor === 'day' ? this.canDismissDay() : !this.isSavingSettings()),
        });
        const subscription = dialog.afterClosed().subscribe(() => {
            if (editor === 'day') {
                this.closeDayEditor();
            } else {
                this.closeSettings();
            }
        });
        return () => {
            disposing = true;
            subscription.unsubscribe();
            dialog.close();
        };
    }

    protected openSettings(): void {
        if (this.settingsPending() || this.cycle() === null) {
            return;
        }
        this.facade.cancelSettingsEdit();
        this.isDayEditorOpen.set(false);
        this.isSettingsOpen.set(true);
    }

    protected closeSettings(): void {
        if (this.isSavingSettings()) {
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

    protected deleteMenstrualEpisode(episodeId: MenstrualEpisodeId, renderedProfileId: CycleProfileId): void {
        const episode = this.facade.menstrualEpisodes().find(item => item.id === episodeId);
        if (episode === undefined || this.cycleProfileId() !== renderedProfileId) {
            return;
        }
        const date = new Intl.DateTimeFormat(this.appLocale(), { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(episode.startDate));
        this.openRouteDialog(FdUiConfirmDialogComponent, {
            size: 'sm',
            data: {
                title: this.translateService.instant('CYCLE_TRACKING.DELETE_EPISODE_TITLE', { date }),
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

    protected cancelFactorEdit(): void {
        if (this.isSavingFactor()) {
            return;
        }
        if (this.factors().length === 0) {
            this.closePanel();
            return;
        }
        this.guardDraft(this.facade.hasUnsavedFactorChanges(), () => {
            this.facade.cancelFactorEdit();
        });
    }

    protected changeEpisodeEditor(episodeId: MenstrualEpisodeId | null): void {
        if (this.facade.isEpisodeBusy()) {
            return;
        }
        this.guardDraft(this.facade.hasUnsavedEpisodeChanges(), () => {
            if (episodeId === null) {
                this.facade.cancelMenstrualEpisodeEdit();
            } else {
                this.facade.editMenstrualEpisode(episodeId);
            }
        });
    }

    private guardDraft(changed: boolean, proceed: () => void): void {
        if (changed) {
            this.confirmDiscard(proceed);
        } else {
            proceed();
        }
    }

    private confirmDiscard(discard: () => void): void {
        if (this.discardDialog !== undefined) {
            return;
        }
        const profileId = this.cycleProfileId();
        this.discardDialog = this.dialogService.open(FdUiConfirmDialogComponent, {
            size: 'sm',
            data: {
                title: this.translateService.instant('CYCLE_TRACKING.DISCARD_TITLE'),
                message: this.translateService.instant('CYCLE_TRACKING.DISCARD_MESSAGE'),
                cancelLabel: this.translateService.instant('CYCLE_TRACKING.KEEP_EDITING'),
                confirmLabel: this.translateService.instant('UNSAVED_CHANGES.DISCARD'),
                danger: true,
            },
        });
        this.discardDialog
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(confirmed => {
                this.discardDialog = undefined;
                if (confirmed === true && this.cycleProfileId() === profileId) {
                    discard();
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
        this.tourService.start(this.localizedTour.build(CYCLE_TRACKING_TOUR), { force });
    }

    private option<T>(value: T, labelKey: string): FdUiSelectOption<T> {
        return {
            value,
            label: this.translateService.instant(labelKey),
        };
    }
}

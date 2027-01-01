import { inject, Injectable } from '@angular/core';

import type { CycleFactorId, CycleProfileId, MenstrualEpisodeId } from '../../../shared/models/semantics/entity-id';
import { CycleDayFacade } from './cycle-day.facade';
import { CycleEpisodeFacade } from './cycle-episode.facade';
import { CycleFactorFacade } from './cycle-factor.facade';
import { CycleSettingsFacade } from './cycle-settings.facade';
import { CycleTrackingStateFacade } from './cycle-tracking-state.facade';
export type { CycleDayFormModel, CycleSettingsFormModel } from './cycle-tracking.form-models';

@Injectable()
export class CycleTrackingFacade {
    private readonly state = inject(CycleTrackingStateFacade);
    private readonly settings = inject(CycleSettingsFacade);
    private readonly day = inject(CycleDayFacade);
    private readonly factor = inject(CycleFactorFacade);
    private readonly episode = inject(CycleEpisodeFacade);
    public readonly isLoading = this.state.isLoading;
    public readonly hasProfileResult = this.state.hasProfileResult;
    public readonly hasNutritionResult = this.state.hasNutritionResult;
    public readonly loadError = this.state.loadError;
    public readonly isSavingCycle = this.state.isSavingCycle;
    public readonly createError = this.state.createError;
    public readonly isSavingSettings = this.state.isSavingSettings;
    public readonly isSavingDay = this.state.isSavingDay;
    public readonly isDayMutationPending = this.state.isDayMutationPending;
    public readonly isProfileMutationPending = this.state.isProfileMutationPending;
    public readonly isSavingFactor = this.state.isSavingFactor;
    public readonly isSavingEpisode = this.state.isSavingEpisode;
    public readonly excludingEpisodeId = this.state.excludingEpisodeId;
    public readonly deletingEpisodeId = this.state.deletingEpisodeId;
    public readonly episodeError = this.state.episodeError;
    public readonly isEpisodeBusy = this.state.isEpisodeBusy;
    public readonly daySaveRevision = this.state.daySaveRevision;
    public readonly dayError = this.state.dayError;
    public readonly settingsSaveRevision = this.state.settingsSaveRevision;
    public readonly settingsError = this.state.settingsError;
    public readonly factorError = this.state.factorError;
    public readonly clearingDayDate = this.state.clearingDayDate;
    public readonly dayClearError = this.state.dayClearError;
    public readonly confirmingPeriodStartDate = this.state.confirmingPeriodStartDate;
    public readonly periodStartError = this.state.periodStartError;
    public readonly editingDayDate = this.state.editingDayDate;
    public readonly editingFactorId = this.state.editingFactorId;
    public readonly editingEpisodeId = this.state.editingEpisodeId;
    public readonly isLoadingNutritionSummary = this.state.isLoadingNutritionSummary;
    public readonly today = this.state.today;
    public readonly timeZone = this.state.timeZone;
    public readonly cycle = this.state.cycle;
    public readonly nutritionSummary = this.state.nutritionSummary;
    public readonly nutritionError = this.state.nutritionError;
    public readonly startCycleModel = this.settings.startCycleModel;
    public readonly startCycleForm = this.settings.startCycleForm;
    public readonly settingsModel = this.settings.settingsModel;
    public readonly settingsForm = this.settings.settingsForm;
    public readonly dayModel = this.day.dayModel;
    public readonly dayForm = this.day.dayForm;
    public readonly factorModel = this.factor.factorModel;
    public readonly factorForm = this.factor.factorForm;
    public readonly hasUnsavedFactorChanges = this.factor.hasUnsavedFactorChanges;
    public readonly nutritionConsentRevoked = this.state.nutritionConsentRevoked;
    public readonly hasUnsavedEpisodeChanges = this.episode.hasUnsavedEpisodeChanges;
    public readonly episodeModel = this.episode.episodeModel;
    public readonly episodeForm = this.episode.episodeForm;
    public readonly predictions = this.state.predictions;
    public readonly bleedingEntries = this.state.bleedingEntries;
    public readonly symptoms = this.state.symptoms;
    public readonly factors = this.state.factors;
    public readonly fertilitySignals = this.state.fertilitySignals;
    public readonly menstrualEpisodes = this.state.menstrualEpisodes;
    public readonly fertilityConsentGranted = this.state.fertilityConsentGranted;
    public cancelSettingsEdit(): void {
        this.settings.cancelSettingsEdit();
    }
    public startCycle(): void {
        this.settings.startCycle();
    }
    public saveDay(): void {
        this.day.saveDay();
    }
    public beginDayEntry(profileId: CycleProfileId): void {
        this.day.beginDayEntry(profileId);
    }
    public hasUnsavedDayChanges(): boolean {
        return this.day.hasUnsavedDayChanges();
    }
    public requestDayChange(date: string | null): ((confirmed: boolean) => void) | null {
        return this.day.requestDayChange(date);
    }
    public editDay(date: string): void {
        this.day.editDay(date);
    }
    public cancelDayEdit(): void {
        this.day.cancelDayEdit();
    }
    public async submitFactorAsync(): Promise<boolean> {
        return this.factor.submitFactorAsync();
    }
    public editFactor(factorId: CycleFactorId): void {
        this.factor.editFactor(factorId);
    }
    public cancelFactorEdit(): void {
        this.factor.cancelFactorEdit();
    }
    public endFactorToday(factorId: CycleFactorId): void {
        this.factor.endFactorToday(factorId);
    }
    public async endFactorTodayAsync(factorId: CycleFactorId): Promise<void> {
        return this.factor.endFactorTodayAsync(factorId);
    }
    public clearDay(date: string): void {
        this.day.clearDay(date);
    }
    public confirmPeriodStart(date: string): void {
        this.day.confirmPeriodStart(date);
    }
    public editMenstrualEpisode(episodeId: MenstrualEpisodeId): void {
        this.episode.editMenstrualEpisode(episodeId);
    }
    public cancelMenstrualEpisodeEdit(): void {
        this.episode.cancelMenstrualEpisodeEdit();
    }
    public async toggleMenstrualEpisodePredictionAsync(episodeId: MenstrualEpisodeId): Promise<void> {
        return this.episode.toggleMenstrualEpisodePredictionAsync(episodeId);
    }
    public async deleteMenstrualEpisodeAsync(episodeId: MenstrualEpisodeId): Promise<void> {
        return this.episode.deleteMenstrualEpisodeAsync(episodeId);
    }
    public initialize(): void {
        const profileId = this.state.cycle()?.id;
        this.state.loadCycle(cycle => {
            const sameProfile = cycle?.id === profileId;
            if (profileId !== undefined && !sameProfile) {
                this.day.clearAfterProfileChange();
                this.factor.clearAfterProfileChange();
                this.episode.clearAfterProfileChange();
            }
            if (cycle !== null && (!sameProfile || !this.settingsForm().dirty())) {
                this.settings.cancelSettingsEdit();
            }
        });
    }

    public retryNutritionSummary(): void {
        if (this.nutritionError() !== null) {
            this.state.refreshNutritionSummary();
        }
    }
}

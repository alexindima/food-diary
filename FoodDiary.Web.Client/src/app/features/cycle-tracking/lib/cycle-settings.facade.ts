import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { disabled, form, max, min, required, submit, validate } from '@angular/forms/signals';
import { filter, firstValueFrom, takeUntil, tap } from 'rxjs';

import { formatDateInputValue, parseLocalDateInputValue } from '../../../shared/lib/local-date.utils';
import {
    type CreateCyclePayload,
    CYCLE_REPRODUCTIVE_STATE_CYCLING,
    CYCLE_TRACKING_GOAL_PERIOD_AWARENESS,
    CYCLE_TRACKING_MODE_PERIOD_TRACKING,
    type CycleResponse,
    type UpdateCycleSettingsPayload,
} from '../../../shared/models/cycle.data';
import { CyclesService } from '../api/cycles.service';
import {
    DEFAULT_AVERAGE_CYCLE_LENGTH,
    DEFAULT_AVERAGE_PERIOD_LENGTH,
    DEFAULT_LUTEAL_LENGTH,
    MAX_AVERAGE_CYCLE_LENGTH,
    MAX_AVERAGE_PERIOD_LENGTH,
    MAX_LUTEAL_LENGTH,
    MIN_AVERAGE_CYCLE_LENGTH,
    MIN_AVERAGE_PERIOD_LENGTH,
    MIN_LUTEAL_LENGTH,
} from './cycle-tracking.config';
import type { CycleSettingsFormModel, StartCycleFormModel } from './cycle-tracking.form-models';
import { toCycleDateKey } from './cycle-tracking.mapper';
import { CycleTrackingStateFacade } from './cycle-tracking-state.facade';

@Injectable()
export class CycleSettingsFacade {
    private readonly cyclesService = inject(CyclesService);
    private readonly destroyRef = inject(DestroyRef);

    private readonly state = inject(CycleTrackingStateFacade);
    private readonly cycleProfileId = computed(() => this.state.cycle()?.id);
    private readonly cycleProfileChanges = toObservable(this.cycleProfileId);
    public readonly startCycleModel = signal(this.initialPreferences());

    private initialPreferences(): StartCycleFormModel {
        return {
            trackingStartDate: formatDateInputValue(this.state.today()),
            mode: CYCLE_TRACKING_MODE_PERIOD_TRACKING,
            averageCycleLength: DEFAULT_AVERAGE_CYCLE_LENGTH,
            averagePeriodLength: DEFAULT_AVERAGE_PERIOD_LENGTH,
            lutealLength: DEFAULT_LUTEAL_LENGTH,
            isRegular: false,
            showFertilityEstimates: false,
            discreetNotifications: true,
            goal: CYCLE_TRACKING_GOAL_PERIOD_AWARENESS,
            reproductiveState: CYCLE_REPRODUCTIVE_STATE_CYCLING,
            hideFromDashboard: false,
            cycleTrackingConsentGranted: false,
            nutritionInsightsConsentGranted: false,
            fertilitySignalsConsentGranted: false,
        };
    }

    private readonly submitStartCycleFormAsync = async (): Promise<void> => {
        await this.startCycleAsync();
    };

    public readonly startCycleForm = form(
        this.startCycleModel,
        path => {
            disabled(path, { when: () => this.state.isSavingCycle() });
            required(path.trackingStartDate);
            validate(path.trackingStartDate, ({ value }) => {
                const date = parseLocalDateInputValue(value());
                return date !== null && formatDateInputValue(date) === value() && date <= this.state.today()
                    ? undefined
                    : { kind: 'trackingDate', message: 'CYCLE_TRACKING.TRACKING_DATE_ERROR' };
            });
            required(path.goal);
            required(path.reproductiveState);
            required(path.cycleTrackingConsentGranted, { message: 'CYCLE_TRACKING.CONSENT_REQUIRED' });
            validate(path.averageCycleLength, ({ value }) =>
                value() === null || Number.isInteger(value()) ? undefined : { kind: 'integer' },
            );
            min(path.averageCycleLength, MIN_AVERAGE_CYCLE_LENGTH);
            max(path.averageCycleLength, MAX_AVERAGE_CYCLE_LENGTH);
            validate(path.averagePeriodLength, ({ value }) =>
                value() === null || Number.isInteger(value()) ? undefined : { kind: 'integer' },
            );
            min(path.averagePeriodLength, MIN_AVERAGE_PERIOD_LENGTH);
            max(path.averagePeriodLength, MAX_AVERAGE_PERIOD_LENGTH);
            validate(path.lutealLength, ({ value }) => (value() === null || Number.isInteger(value()) ? undefined : { kind: 'integer' }));
            min(path.lutealLength, MIN_LUTEAL_LENGTH);
            max(path.lutealLength, MAX_LUTEAL_LENGTH);
        },
        {
            submission: {
                action: this.submitStartCycleFormAsync,
            },
        },
    );

    public readonly settingsModel = signal<CycleSettingsFormModel>({
        mode: CYCLE_TRACKING_MODE_PERIOD_TRACKING,
        averageCycleLength: DEFAULT_AVERAGE_CYCLE_LENGTH,
        averagePeriodLength: DEFAULT_AVERAGE_PERIOD_LENGTH,
        lutealLength: DEFAULT_LUTEAL_LENGTH,
        isRegular: false,
        showFertilityEstimates: false,
        discreetNotifications: true,
        goal: CYCLE_TRACKING_GOAL_PERIOD_AWARENESS,
        reproductiveState: CYCLE_REPRODUCTIVE_STATE_CYCLING,
        hideFromDashboard: false,
    });

    private readonly submitSettingsFormAsync = async (): Promise<void> => {
        await this.saveSettingsAsync();
    };

    public readonly settingsForm = form(
        this.settingsModel,
        path => {
            disabled(path, { when: () => this.state.isSavingSettings() });
            required(path.goal);
            required(path.reproductiveState);
            validate(path.averageCycleLength, ({ value }) =>
                value() === null || Number.isInteger(value()) ? undefined : { kind: 'integer' },
            );
            required(path.averageCycleLength);
            min(path.averageCycleLength, MIN_AVERAGE_CYCLE_LENGTH);
            max(path.averageCycleLength, MAX_AVERAGE_CYCLE_LENGTH);
            validate(path.averagePeriodLength, ({ value }) =>
                value() === null || Number.isInteger(value()) ? undefined : { kind: 'integer' },
            );
            required(path.averagePeriodLength);
            min(path.averagePeriodLength, MIN_AVERAGE_PERIOD_LENGTH);
            max(path.averagePeriodLength, MAX_AVERAGE_PERIOD_LENGTH);
            validate(path.lutealLength, ({ value }) => (value() === null || Number.isInteger(value()) ? undefined : { kind: 'integer' }));
            required(path.lutealLength);
            min(path.lutealLength, MIN_LUTEAL_LENGTH);
            max(path.lutealLength, MAX_LUTEAL_LENGTH);
        },
        { submission: { action: this.submitSettingsFormAsync } },
    );

    public cancelSettingsEdit(): void {
        if (this.state.isSavingSettings()) {
            return;
        }
        this.state.settingsError.set(null);
        const cycle = this.state.cycle();
        if (cycle === null) {
            return;
        }
        this.settingsForm().reset({
            mode: cycle.mode,
            averageCycleLength: cycle.averageCycleLength,
            averagePeriodLength: cycle.averagePeriodLength,
            lutealLength: cycle.lutealLength,
            isRegular: cycle.isRegular,
            showFertilityEstimates: cycle.showFertilityEstimates,
            discreetNotifications: cycle.discreetNotifications,
            goal: cycle.goal,
            reproductiveState: cycle.reproductiveState,
            hideFromDashboard: cycle.hideFromDashboard,
        });
    }

    public startCycle(): void {
        void submit(this.startCycleForm);
    }

    private async startCycleAsync(): Promise<void> {
        if (this.state.isLoading() || this.state.cycle() !== null) {
            return;
        }
        const formValue = this.startCycleModel();
        const payload: CreateCyclePayload = {
            trackingStartDate: toCycleDateKey(formValue.trackingStartDate),
            mode: formValue.mode,
            averageCycleLength: formValue.averageCycleLength ?? undefined,
            averagePeriodLength: formValue.averagePeriodLength ?? undefined,
            lutealLength: formValue.lutealLength ?? undefined,
            isRegular: formValue.isRegular,
            isOnboardingComplete: true,
            showFertilityEstimates: formValue.showFertilityEstimates,
            discreetNotifications: formValue.discreetNotifications,
            goal: formValue.goal,
            reproductiveState: formValue.reproductiveState,
            hideFromDashboard: formValue.hideFromDashboard,
            cycleTrackingConsentGranted: formValue.cycleTrackingConsentGranted,
            nutritionInsightsConsentGranted: formValue.nutritionInsightsConsentGranted,
            fertilitySignalsConsentGranted: formValue.fertilitySignalsConsentGranted,
        };

        this.state.createError.set(null);
        this.state.isSavingCycle.set(true);
        try {
            const cycle = await firstValueFrom(this.cyclesService.create(payload).pipe(takeUntilDestroyed(this.destroyRef)));
            this.startCycleForm().reset(this.initialPreferences());
            this.state.acceptProfileWrite(cycle);
            this.state.refreshNutritionSummary();
        } catch {
            this.state.createError.set('CYCLE_TRACKING.CREATE_CYCLE_FAILED');
        } finally {
            this.state.isSavingCycle.set(false);
        }
    }

    private async saveSettingsAsync(): Promise<void> {
        const currentCycle = this.state.cycle();
        if (this.state.isProfileMutationPending()) {
            return;
        }

        const formValue = this.settingsModel();
        const { averageCycleLength, averagePeriodLength, lutealLength } = formValue;
        if (currentCycle === null || averageCycleLength === null || averagePeriodLength === null || lutealLength === null) {
            return;
        }
        const payload: Required<UpdateCycleSettingsPayload> = {
            mode: formValue.mode,
            averageCycleLength,
            averagePeriodLength,
            lutealLength,
            isRegular: formValue.isRegular,
            showFertilityEstimates: formValue.showFertilityEstimates,
            discreetNotifications: formValue.discreetNotifications,
            goal: formValue.goal,
            reproductiveState: formValue.reproductiveState,
            hideFromDashboard: formValue.hideFromDashboard,
        };

        this.state.settingsError.set(null);
        this.state.isSavingSettings.set(true);
        const ownsProfile = (): boolean => this.cycleProfileId() === currentCycle.id && !this.destroyRef.destroyed;
        const profileChanged = this.cycleProfileChanges.pipe(filter(() => !ownsProfile()));
        try {
            if (this.hasSettingsChanges(currentCycle, payload)) {
                await firstValueFrom(
                    this.cyclesService.updateSettings(currentCycle.id, payload).pipe(
                        filter(ownsProfile),
                        tap(cycle => {
                            this.state.acceptProfileWrite(cycle);
                        }),
                        takeUntil(profileChanged),
                        takeUntilDestroyed(this.destroyRef),
                    ),
                );
            }
            if (!ownsProfile()) {
                return;
            }
            this.state.refreshNutritionSummary();
            this.state.settingsSaveRevision.update(revision => revision + 1);
        } catch {
            if (ownsProfile()) {
                this.state.settingsError.set('CYCLE_TRACKING.SAVE_SETTINGS_FAILED');
                this.state.refreshNutritionSummary();
            }
        } finally {
            this.state.isSavingSettings.set(false);
        }
    }

    private hasSettingsChanges(cycle: CycleResponse, payload: Required<UpdateCycleSettingsPayload>): boolean {
        // The server derives the legacy mode from the explicit goal and reproductive state.
        const persisted: Readonly<Record<string, unknown>> = cycle;
        const requested: Array<[string, unknown]> = Object.entries(payload);
        return requested.some(([field, value]) => field !== 'mode' && value !== persisted[field]);
    }
}

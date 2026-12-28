import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { disabled, form, max, min, required, validate } from '@angular/forms/signals';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';

import { MAX_PROFILE_HEIGHT_CM } from '../../../shared/lib/profile-completeness';
import { MeasurementSystemService } from '../../../shared/measurements/measurement-system.service';
import { WEIGHT_MEASUREMENT_LIMITS } from '../../weight-history/contracts/weight-measurement-actions';
import { type DashboardSetupDraft, GOALS_STEP, type SetupMode, type SetupStep, type SetupValues } from '../models/dashboard-setup';
import { calculateMaintenance, classicMacros, MAX_SETUP_CALORIES, MIN_SETUP_CALORIES } from './dashboard-setup-calculation';

const PRECISION = WEIGHT_MEASUREMENT_LIMITS.digits;
const STEP = 0.1;
const DECIMAL_BASE = 10;
const WEIGHT_FACTOR = DECIMAL_BASE ** PRECISION;

function measurementError(amount: number | null): { kind: string } | undefined {
    if (amount !== null && (!Number.isFinite(amount) || Number(amount.toFixed(PRECISION)) !== amount)) {
        return { kind: 'invalidNumber' };
    }
    return undefined;
}

@Injectable()
export class DashboardSetupFormFacade {
    public readonly draft = inject<DashboardSetupDraft>(FD_UI_DIALOG_DATA);
    public readonly units = inject(MeasurementSystemService);
    private readonly initial = this.draft.values();
    private readonly initialHeight = this.initial.heightCm === null ? null : this.units.displayLength(this.initial.heightCm, PRECISION);
    private readonly initialWeight = this.initial.weightKg === null ? null : this.units.displayWeight(this.initial.weightKg, PRECISION);
    private readonly model = signal<SetupValues>({ ...this.initial, heightCm: this.initialHeight, weightKg: this.initialWeight });
    public readonly invalidDate = signal(false);
    public readonly step = this.draft.step;
    public readonly mode = this.draft.mode;
    public readonly locked = computed(() => this.draft.appliedCalories() !== null);
    private readonly minWeight = this.units.displayWeight(WEIGHT_MEASUREMENT_LIMITS.min, PRECISION);
    private readonly maxWeight = this.units.displayWeight(WEIGHT_MEASUREMENT_LIMITS.max, PRECISION);
    private readonly maxHeight = this.units.displayLength(MAX_PROFILE_HEIGHT_CM, PRECISION);

    public readonly fields = form(this.model, path => {
        const inactive = (step: SetupStep): boolean => this.step() !== step;
        disabled(path.birthDate, { when: () => inactive(1) });
        disabled(path.gender, { when: () => inactive(1) });
        disabled(path.activityLevel, { when: () => inactive(1) });
        disabled(path.heightCm, { when: () => inactive(1) });
        disabled(path.weightKg, { when: () => inactive(2) });
        disabled(path.customCalories, { when: () => inactive(GOALS_STEP) || this.mode() === 'estimate' || this.locked() });
        required(path.birthDate);
        validate(path.birthDate, () => (this.invalidDate() ? { kind: 'date' } : undefined));
        required(path.gender);
        required(path.activityLevel);
        required(path.heightCm);
        validate(path.heightCm, ({ value }) => measurementError(value()));
        min(path.heightCm, 1);
        max(path.heightCm, this.maxHeight);
        required(path.weightKg);
        validate(path.weightKg, ({ value }) => measurementError(value()));
        min(path.weightKg, this.minWeight);
        max(path.weightKg, this.maxWeight);
        required(path.customCalories);
        validate(path.customCalories, ({ value }) =>
            value() !== null && !Number.isInteger(value()) ? { kind: 'invalidNumber', message: 'DASHBOARD.GUIDE.WHOLE_NUMBER' } : undefined,
        );
        min(path.customCalories, MIN_SETUP_CALORIES);
        max(path.customCalories, MAX_SETUP_CALORIES);
    });

    private readonly canonical = computed<SetupValues>(() => {
        const model = this.model();
        const height = model.heightCm;
        const weight = model.weightKg;
        return {
            ...model,
            birthDate: this.invalidDate() ? null : model.birthDate,
            heightCm: height === this.initialHeight ? this.initial.heightCm : height === null ? null : this.units.canonicalLength(height),
            weightKg: weight === this.initialWeight ? this.initial.weightKg : weight === null ? null : this.units.canonicalWeight(weight),
        };
    });
    public readonly estimate = computed(() => {
        const values = this.canonical();
        const { birthDate, gender, activityLevel } = values;
        if (birthDate === null || gender === null || activityLevel === null || this.draft.skipped()) {
            return null;
        }
        return calculateMaintenance({ ...values, birthDate, gender, activityLevel }, this.draft.openedAt);
    });
    public readonly calories = computed(() => {
        const target = this.mode() === 'estimate' ? this.estimate()?.calories : this.model().customCalories;
        return target !== undefined &&
            target !== null &&
            Number.isInteger(target) &&
            target >= MIN_SETUP_CALORIES &&
            target <= MAX_SETUP_CALORIES
            ? target
            : null;
    });
    public readonly macros = computed(() => {
        const target = this.calories();
        return target === null ? null : classicMacros(target);
    });
    public readonly unchangedWeight = computed(() => this.canonical().weightKg === this.draft.latest?.weightKg);

    public constructor() {
        inject(DestroyRef).onDestroy(() => {
            this.remember();
        });
    }

    public remember(): void {
        this.draft.values.set(this.canonical());
    }

    public choose(mode: SetupMode): void {
        if (this.locked()) {
            return;
        }
        if (mode === 'custom' && this.model().customCalories === null) {
            this.fields.customCalories().value.set(this.estimate()?.calories ?? this.draft.user.dailyCalorieTarget ?? null);
        }
        this.mode.set(mode);
    }

    public goTo(step: SetupStep): void {
        if (this.locked()) {
            return;
        }
        this.draft.skipped.set(step === GOALS_STEP && this.step() === 1);
        if (step === GOALS_STEP) {
            this.choose(this.estimate() === null ? 'custom' : 'estimate');
        }
        this.step.set(step);
        this.fields().reset();
    }

    public adjustWeight(direction: 1 | -1): void {
        const weight = this.model().weightKg;
        if (weight === null || !Number.isFinite(weight)) {
            this.fields.weightKg().focusBoundControl();
            return;
        }
        const rounded = Math.round((weight + direction * STEP) * WEIGHT_FACTOR) / WEIGHT_FACTOR;
        this.fields.weightKg().value.set(Math.max(this.minWeight, Math.min(this.maxWeight, rounded)));
    }
}

import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { PERCENT_MULTIPLIER } from '../../../../shared/lib/nutrition.constants';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import type { BodyTargetKey } from '../../lib/goals.facade';
import { BODY_TARGET_MAXIMUMS, isBodyTargetValid, isGoalNumberValid } from './goals-editor.models';
import { GoalsNumberInputDirective } from './goals-number-input.directive';

const BODY_TARGET_FRACTION_DIGITS = 2;
const WATER_PORTION_ML = 250;
const WATER_PRESETS_ML = { small: 1500, medium: 2000, large: 2500 };
const FULL_GLASS_ILLUSTRATION_ML = 3000;
const BODY_ROWS = [
    { key: 'weight', label: 'GOALS_PAGE.BODY_TARGET_WEIGHT', icon: 'monitor_weight' },
    { key: 'waist', label: 'GOALS_PAGE.SIDE.WAIST', icon: 'straighten' },
] as const;

type BodyDifference = { difference: number | null; increase: boolean; reached: boolean };

function bodyDifference(current: number | null, target: number, invalid: boolean): BodyDifference {
    const delta = !invalid && current !== null && target > 0 ? target - current : null;
    return {
        difference: delta === 0 ? null : delta,
        increase: delta !== null && delta > 0,
        reached: delta === 0,
    };
}

@Component({
    selector: 'fd-goals-side-cards',
    imports: [
        TranslatePipe,
        LocalizedNumberPipe,
        FdUiCardComponent,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiFormErrorComponent,
        GoalsNumberInputDirective,
    ],
    templateUrl: './goals-side-cards.html',
    styleUrl: './goals-side-cards.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoalsSideCardsComponent {
    private readonly measurements = inject(MeasurementSystemService);
    protected readonly language = injectCurrentLanguage();
    public readonly water = input.required<number>();
    public readonly waterIncomplete = input.required<boolean>();
    public readonly currentBody = input.required<Record<BodyTargetKey, number | null>>();
    public readonly bodyTargets = input.required<Record<BodyTargetKey, number>>();
    public readonly invalidBodyTargets = input.required<Record<BodyTargetKey, boolean>>();

    public readonly waterChange = output<number | null>();
    public readonly bodyTargetChange = output<{ key: BodyTargetKey; value: number | null }>();

    protected readonly waterInvalid = computed(() => this.waterIncomplete() || !isGoalNumberValid(this.water()));
    protected readonly portion = WATER_PORTION_ML;
    protected readonly servings = computed(() => {
        // Match the displayed precision without changing the user's actual goal.
        const amount = Number(this.water().toFixed(2));
        if (amount < WATER_PORTION_ML || this.waterInvalid()) {
            return null;
        }
        return { count: Math.floor(amount / WATER_PORTION_ML), remainder: amount % WATER_PORTION_ML };
    });
    protected readonly glassLevel = computed(() =>
        this.waterInvalid() ? 0 : Math.min(1, this.water() / FULL_GLASS_ILLUSTRATION_ML) * PERCENT_MULTIPLIER,
    );
    protected readonly waterOptions = computed(() =>
        Object.values(WATER_PRESETS_ML).map(value => ({ value, active: !this.waterInvalid() && this.water() === value })),
    );
    protected readonly bodyRows = computed(() =>
        BODY_ROWS.map(row => {
            const key = row.key;
            const id = `goals-editor-${key}`;
            const value = this.bodyTargets()[key];
            const target = this.displayMeasurement(key, value);
            const raw = this.currentBody()[key];
            const current = raw !== null && raw > 0 ? this.displayMeasurement(key, raw) : null;
            const invalid = this.invalidBodyTargets()[key] || !isBodyTargetValid(key, value);
            return {
                ...row,
                id,
                target,
                current,
                invalid,
                unset: !invalid && target === 0,
                errorId: invalid ? `${id}-error` : null,
                max: this.displayMeasurement(key, BODY_TARGET_MAXIMUMS[key]),
                unit: key === 'weight' ? this.measurements.weightUnitKey() : this.measurements.lengthUnitKey(),
                ...bodyDifference(current, target, invalid),
            };
        }),
    );

    protected updateBodyTarget(key: BodyTargetKey, field: HTMLInputElement, value: number | null): void {
        // Validate in the displayed units before rounding back to canonical ones.
        if (value === null || !field.validity.valid) {
            this.bodyTargetChange.emit({ key, value: null });
            return;
        }
        const canonicalValue = key === 'weight' ? this.measurements.canonicalWeight(value) : this.measurements.canonicalLength(value);
        this.bodyTargetChange.emit({ key, value: canonicalValue });
    }

    private displayMeasurement(key: BodyTargetKey, value: number): number {
        return key === 'weight'
            ? this.measurements.displayWeight(value, BODY_TARGET_FRACTION_DIGITS)
            : this.measurements.displayLength(value, BODY_TARGET_FRACTION_DIGITS);
    }
}

import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSelectComponent, type FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';
import { FdUiSwitchComponent } from 'fd-ui-kit/switch/fd-ui-switch';

import type { CycleReproductiveState, CycleTrackingGoal } from '../../../../shared/models/cycle.data';
import type { CycleSettingsFormModel, StartCycleFormModel } from '../../lib/cycle-tracking.form-models';

@Component({
    selector: 'fd-cycle-preferences',
    imports: [
        TranslatePipe,
        FormField,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiInputComponent,
        FdUiSelectComponent,
        FdUiSwitchComponent,
    ],
    templateUrl: './cycle-preferences.html',
    styleUrl: './cycle-preferences.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CyclePreferencesComponent {
    public readonly fields = input.required<FieldTree<CycleSettingsFormModel> | FieldTree<StartCycleFormModel>>();
    public readonly goalOptions = input.required<Array<FdUiSelectOption<CycleTrackingGoal>>>();
    public readonly reproductiveStateOptions = input.required<Array<FdUiSelectOption<CycleReproductiveState>>>();
    public readonly includeLuteal = input(false);

    private readonly expanded = signal(false);
    protected readonly cycleLengthError = computed(() => this.numberError('averageCycleLength', 'CYCLE_TRACKING.AVG_LENGTH_ERROR'));
    protected readonly periodLengthError = computed(() => this.numberError('averagePeriodLength', 'CYCLE_TRACKING.PERIOD_LENGTH_ERROR'));
    protected readonly lutealLengthError = computed(() => this.numberError('lutealLength', 'CYCLE_TRACKING.LUTEAL_LENGTH_ERROR'));
    protected readonly lengthsOpen = computed(() => this.expanded() || this.hasLengthError());
    protected readonly hasLengthError = computed(
        () => this.cycleLengthError() !== null || this.periodLengthError() !== null || this.lutealLengthError() !== null,
    );
    protected readonly lengthSummary = computed(() => {
        const { averageCycleLength, averagePeriodLength } = this.fields();
        const cycle = averageCycleLength().value();
        const period = averagePeriodLength().value();
        if (
            (!this.includeLuteal() && !averageCycleLength().dirty() && !averagePeriodLength().dirty()) ||
            (cycle === null && period === null)
        ) {
            return null;
        }
        return { cycle: cycle ?? '—', period: period ?? '—' };
    });

    protected toggleLengths(): void {
        this.expanded.update(open => !open);
    }

    protected setSwitch(field: FieldTree<boolean>, checked: boolean): void {
        if (!field().disabled()) {
            field().value.set(checked);
            field().markAsDirty();
            field().markAsTouched();
        }
    }

    private numberError(name: 'averageCycleLength' | 'averagePeriodLength' | 'lutealLength', message: string): string | null {
        const field = this.fields()[name]();
        return field.invalid() && (field.dirty() || field.touched()) ? message : null;
    }
}

import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSelectComponent, type FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';

import type { OvulationTestResult } from '../../../../shared/models/cycle.data';
import type { CycleDayFormModel } from '../../lib/cycle-tracking.facade';

@Component({
    selector: 'fd-cycle-day-fertility-fields',
    imports: [TranslatePipe, FormField, FdUiButtonComponent, FdUiInputComponent, FdUiSelectComponent],
    templateUrl: './cycle-day-fertility-fields.html',
    styleUrl: './cycle-day-fertility-fields.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleDayFertilityFieldsComponent {
    public readonly dayForm = input.required<FieldTree<CycleDayFormModel>>();
    public readonly ovulationTestOptions = input.required<Array<FdUiSelectOption<OvulationTestResult>>>();
    public readonly fertilityEnabled = input(false);

    public readonly advancedOpen = model(false);
    protected readonly temperatureError = computed(() => {
        const field = this.dayForm().basalBodyTemperatureCelsius();
        return field.touched() && field.invalid() ? 'CYCLE_TRACKING.TEMPERATURE_RANGE' : null;
    });
    protected readonly cervicalFluidError = computed(() => {
        const field = this.dayForm().cervicalFluid();
        return field.touched() && field.invalid() ? 'CYCLE_TRACKING.CERVICAL_FLUID_TOO_LONG' : null;
    });
}

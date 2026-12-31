import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { form, FormField, max, min, required, validate } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiInputComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiFormDirective, focusFirstInvalidField } from 'fd-ui-kit/form/fd-ui-form.directive';

import type { AttentionSignalSettings } from '../../../../shared/models/dietologist.data';

const fields = [
    { key: 'inactivityDays', id: 'attention-inactivity', label: 'ATTENTION.INACTIVITY_DAYS', minimum: 1, maximum: 30, step: 1 },
    { key: 'calorieDeviationPercent', id: 'attention-calories', label: 'ATTENTION.CALORIE_DEVIATION', minimum: 5, maximum: 100, step: 1 },
    { key: 'weightChangePercent', id: 'attention-weight', label: 'ATTENTION.WEIGHT_CHANGE', minimum: 0.5, maximum: 20, step: 0.5 },
] as const;

export function restoredSettings(value: unknown): AttentionSignalSettings {
    const result = { inactivityDays: 3, calorieDeviationPercent: 25, sustainedDays: 3, weightChangePercent: 3, lookbackDays: 14 };
    if (typeof value === 'object' && value !== null) {
        for (const { key, minimum, maximum, step } of fields) {
            const n: unknown = Reflect.get(value, key);
            if (typeof n === 'number' && Number.isInteger(n / step) && n >= minimum && n <= maximum) {
                result[key] = n;
            }
        }
    }
    return result;
}

@Component({
    selector: 'fd-roster-settings',
    imports: [
        FdUiFormDirective,
        FormField,
        FdUiInputComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiButtonComponent,
        TranslatePipe,
    ],
    templateUrl: './roster-settings.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RosterSettingsComponent {
    protected readonly ref = inject<FdUiDialogRef<RosterSettingsComponent, AttentionSignalSettings>>(FdUiDialogRef);
    private readonly settings = signal({ ...inject<AttentionSignalSettings>(FD_UI_DIALOG_DATA) });
    protected readonly fields = fields;
    protected readonly controls = form(this.settings, path => {
        for (const { key, minimum, maximum, step } of fields) {
            required(path[key]);
            min(path[key], minimum);
            max(path[key], maximum);
            validate(path[key], ctx =>
                Number.isInteger(ctx.value() / step) ? undefined : { kind: 'invalidNumber', message: 'ATTENTION.INVALID_SETTINGS' },
            );
        }
    });
    protected apply(): void {
        if (this.controls().invalid()) {
            this.controls().markAsTouched();
            focusFirstInvalidField(this.controls);
            return;
        }
        this.ref.close(this.settings());
    }
}

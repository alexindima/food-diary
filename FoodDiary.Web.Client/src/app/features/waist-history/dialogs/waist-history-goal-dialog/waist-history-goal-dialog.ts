import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';

import { MeasurementUnitPipe } from '../../../../shared/measurements/measurement-display.pipe';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import { MAX_DESIRED_WAIST_CM, WAIST_INPUT_FRACTION_DIGITS } from '../../lib/waist-history.constants';
import { WaistHistoryFacade } from '../../lib/waist-history.facade';

@Component({
    selector: 'fd-waist-history-goal-dialog',
    imports: [
        FdUiButtonComponent,
        FdUiDialogComponent,
        FdUiInputComponent,
        FormField,
        FdUiFormDirective,
        MeasurementUnitPipe,
        TranslatePipe,
    ],
    templateUrl: './waist-history-goal-dialog.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WaistHistoryGoalDialogComponent {
    protected readonly measurements = inject(MeasurementSystemService);
    private readonly facade = inject(WaistHistoryFacade);
    private readonly dialogRef = inject(FdUiDialogRef<WaistHistoryGoalDialogComponent, 'history'>);
    private readonly initialSaveVersion = this.facade.desiredWaistSaveVersion();
    protected readonly desiredWaistCm = this.facade.desiredWaistCm;
    protected readonly form = this.facade.desiredWaistForm;
    protected readonly waistField = this.facade.desiredWaistForm.circumference;
    protected readonly isSaving = this.facade.isDesiredWaistSaving;
    protected readonly actionError = this.facade.goalActionError;

    protected readonly goalError = computed(() => {
        const field = this.waistField();
        return field.invalid() && (field.touched() || field.dirty()) ? 'WAIST_HISTORY.GOAL_VALUE_RANGE' : null;
    });
    protected readonly goalRange = computed(() => ({
        max: this.measurements.displayLength(MAX_DESIRED_WAIST_CM, WAIST_INPUT_FRACTION_DIGITS),
    }));

    public constructor() {
        this.facade.clearGoalActionError();
        effect(() => {
            this.dialogRef.disableClose = this.isSaving();
        });
        effect(() => {
            if (this.facade.desiredWaistSaveVersion() > this.initialSaveVersion) {
                this.dialogRef.close();
            }
        });
    }

    protected submit(event: Event): void {
        event.preventDefault();
        this.save();
    }

    protected save(): void {
        if (this.isSaving() || this.form().invalid() || this.waistField().value().trim().length === 0) {
            return;
        }
        this.facade.saveDesiredWaist();
    }

    protected cancelGoal(): void {
        if (!this.isSaving()) {
            this.facade.cancelWaistGoal();
        }
    }

    protected openHistory(): void {
        if (!this.isSaving()) {
            this.dialogRef.close('history');
        }
    }

    protected close(): void {
        if (this.isSaving()) {
            return;
        }
        this.dialogRef.close();
    }
}

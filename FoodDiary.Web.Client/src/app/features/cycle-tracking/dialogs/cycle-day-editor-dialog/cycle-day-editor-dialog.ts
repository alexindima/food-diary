import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDateInputComponent } from 'fd-ui-kit/date-input/fd-ui-date-input';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogShellComponent } from 'fd-ui-kit/dialog-shell/fd-ui-dialog-shell';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import type { FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';
import { FdUiTextareaComponent } from 'fd-ui-kit/textarea/fd-ui-textarea';

import {
    BLEEDING_TYPE_BLEEDING,
    BLEEDING_TYPE_SPOTTING,
    type BleedingType,
    CYCLE_FLOW_HEAVY,
    CYCLE_FLOW_LIGHT,
    CYCLE_FLOW_MEDIUM,
    type CycleFlowLevel,
    type OvulationTestResult,
} from '../../../../shared/models/cycle.data';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { CYCLE_SYMPTOM_FIELDS, type CycleSymptomField } from '../../lib/cycle-tracking.config';
import type { CycleDayFormModel } from '../../lib/cycle-tracking.facade';
import { CycleDayChoicesComponent } from './cycle-day-choices';
import { CycleDayFertilityFieldsComponent } from './cycle-day-fertility-fields';

const SYMPTOM_SEVERITY_MILD = 3;
const SYMPTOM_SEVERITY_MODERATE = 6;
const SYMPTOM_SEVERITY_SEVERE = 9;
const COMPACT_SYMPTOM_LABELS: Partial<Record<CycleSymptomField['key'], string>> = {
    mood: 'CYCLE_TRACKING.SYMPTOM_MOOD_SHORT',
    energy: 'CYCLE_JOURNAL.FATIGUE',
    sleepQuality: 'CYCLE_TRACKING.SYMPTOM_SLEEP_SHORT',
    appetite: 'CYCLE_TRACKING.SYMPTOM_APPETITE_SHORT',
    skin: 'CYCLE_TRACKING.SYMPTOM_SKIN_SHORT',
    stool: 'CYCLE_TRACKING.SYMPTOM_STOOL_SHORT',
    libido: 'CYCLE_TRACKING.SYMPTOM_LIBIDO_SHORT',
};

@Component({
    selector: 'fd-cycle-day-editor-dialog',
    imports: [
        FdUiDialogFooterDirective,
        FdUiDialogShellComponent,
        TranslatePipe,
        FormField,
        FdUiFormDirective,
        FdUiButtonComponent,
        FdUiDateInputComponent,
        FdUiFormErrorComponent,
        CycleDayChoicesComponent,
        CycleDayFertilityFieldsComponent,
        FdUiTextareaComponent,
    ],
    templateUrl: './cycle-day-editor-dialog.html',
    styleUrl: './cycle-day-editor-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleDayEditorDialogComponent {
    protected readonly today = inject(CurrentLocalDayService).today;
    protected readonly isMobile = inject(ViewportService).isMobile;

    public readonly dayForm = input.required<FieldTree<CycleDayFormModel>>();
    public readonly isSaving = input.required<boolean>();
    public readonly isMutationPending = input(false);
    public readonly saveError = input<string | null>(null);
    public readonly confirmedPeriod = input<string | null>(null);
    public readonly allowPeriodStart = input(false);
    public readonly periodRequested = output();
    public readonly editingDate = input<string | null>(null);
    public readonly ovulationTestOptions = input.required<Array<FdUiSelectOption<OvulationTestResult>>>();
    public readonly fertilityEnabled = input(false);
    public readonly closed = output();

    protected readonly notesError = computed(() => {
        const field = this.dayForm().notes();
        return field.touched() && field.errors().some(error => error.kind === 'notesTooLong') ? 'CYCLE_TRACKING.DAY_NOTES_TOO_LONG' : null;
    });

    protected readonly selectedBleeding = computed(() => {
        const form = this.dayForm();
        return form.isBleeding().value() ? form.bleedingType().value() : null;
    });
    protected readonly symptomFields = computed(() =>
        CYCLE_SYMPTOM_FIELDS.map(field => ({
            ...field,
            compactLabelKey: this.isMobile() ? COMPACT_SYMPTOM_LABELS[field.key] : undefined,
            selected: this.isSymptomSelected(field.key),
        })),
    );
    protected readonly selectedSymptomFields = computed(() =>
        this.symptomFields()
            .filter(field => field.selected)
            .map(field => ({
                ...field,
                severity: this.symptomSeverity(field.key),
            })),
    );
    protected readonly symptomSeverityOptions = [
        { value: SYMPTOM_SEVERITY_MILD, labelKey: 'CYCLE_TRACKING.SYMPTOM_IMPACT_3' },
        { value: SYMPTOM_SEVERITY_MODERATE, labelKey: 'CYCLE_TRACKING.SYMPTOM_IMPACT_6' },
        { value: SYMPTOM_SEVERITY_SEVERE, labelKey: 'CYCLE_TRACKING.SYMPTOM_IMPACT_9' },
    ] as const;
    protected readonly bleedingOptions = [
        { value: null, labelKey: 'CYCLE_TRACKING.BLEEDING_NONE' },
        { value: BLEEDING_TYPE_SPOTTING, labelKey: 'CYCLE_TRACKING.BLEEDING_TYPE_SPOTTING' },
        { value: BLEEDING_TYPE_BLEEDING, labelKey: 'CYCLE_TRACKING.BLEEDING_TYPE_BLEEDING' },
    ] as const;
    protected readonly flowOptions = [
        { value: CYCLE_FLOW_LIGHT, labelKey: 'CYCLE_TRACKING.FLOW_LIGHT' },
        { value: CYCLE_FLOW_MEDIUM, labelKey: 'CYCLE_TRACKING.FLOW_MEDIUM' },
        { value: CYCLE_FLOW_HEAVY, labelKey: 'CYCLE_TRACKING.FLOW_HEAVY' },
    ] as const;
    protected readonly advancedOpen = signal(false);

    protected close(): void {
        if (this.isSaving()) {
            return;
        }
        this.advancedOpen.set(false);
        this.closed.emit();
    }

    protected setBleeding(type: BleedingType | null): void {
        this.dayForm()
            .isBleeding()
            .value.set(type !== null);
        if (type !== null) {
            this.dayForm().bleedingType().value.set(type);
        }
    }

    protected setFlow(flow: CycleFlowLevel): void {
        this.dayForm().flow().value.set(flow);
    }

    protected toggleSymptom(key: CycleSymptomField['key']): void {
        const field = this.symptomField(key)();
        field.value.set(field.value() > 0 ? 0 : SYMPTOM_SEVERITY_MILD);
    }

    protected isSymptomSelected(key: CycleSymptomField['key']): boolean {
        return this.symptomField(key)().value() > 0;
    }

    protected symptomSeverity(key: CycleSymptomField['key']): number {
        const value = this.symptomField(key)().value();
        if (value <= SYMPTOM_SEVERITY_MILD) {
            return SYMPTOM_SEVERITY_MILD;
        }

        return value <= SYMPTOM_SEVERITY_MODERATE ? SYMPTOM_SEVERITY_MODERATE : SYMPTOM_SEVERITY_SEVERE;
    }

    protected setSymptomSeverity(key: CycleSymptomField['key'], value: number): void {
        if (value !== this.symptomSeverity(key)) {
            this.symptomField(key)().value.set(value);
        }
    }

    protected symptomField(key: CycleSymptomField['key']): FieldTree<number> {
        return this.dayForm()[key];
    }
}

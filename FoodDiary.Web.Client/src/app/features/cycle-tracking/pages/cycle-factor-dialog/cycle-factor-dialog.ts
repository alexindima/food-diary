import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    input,
    output,
    untracked,
    viewChild,
} from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDateInputComponent } from 'fd-ui-kit/date-input/fd-ui-date-input';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiSelectComponent, type FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';
import { FdUiTextareaComponent } from 'fd-ui-kit/textarea/fd-ui-textarea';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';

import type { CycleFactorType } from '../../../../shared/models/cycle.data';
import type { CycleProfileId } from '../../../../shared/models/semantics/entity-id';
import { CycleJournalDialogComponent } from '../../dialogs/cycle-journal-dialog/cycle-journal-dialog';
import { CycleFactorFacade } from '../../lib/cycle-factor.facade';
import { CycleTrackingStateFacade } from '../../lib/cycle-tracking-state.facade';
import { CycleFactorListComponent } from '../cycle-factor-list/cycle-factor-list';
import type { CycleFactorListItemViewModel } from '../cycle-tracking-page-lib/cycle-tracking-page.types';

@Component({
    selector: 'fd-cycle-factors-dialog',
    imports: [
        FormField,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiDateInputComponent,
        FdUiDialogFooterDirective,
        FdUiFormDirective,
        FdUiFormErrorComponent,
        FdUiSelectComponent,
        FdUiTextareaComponent,
        CycleFactorListComponent,
        CycleJournalDialogComponent,
    ],
    templateUrl: './cycle-factor-dialog.html',
    styleUrl: './cycle-factor-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleFactorsDialogComponent {
    private readonly state = inject(CycleTrackingStateFacade);
    private readonly factors = inject(CycleFactorFacade);
    private readonly addButton = viewChild<FdUiButtonComponent>('addButton');

    public readonly profileId = input.required<CycleProfileId>();
    public readonly items = input.required<CycleFactorListItemViewModel[]>();
    public readonly options = input.required<Array<FdUiSelectOption<CycleFactorType>>>();
    public readonly cancelRequested = output();
    public readonly journalToasts = viewChild(CycleJournalDialogComponent, { read: FdUiToastService });

    // A profile reload may replace the model before Angular unmounts the previous dialog.
    protected readonly currentProfile = computed(() => this.state.cycle()?.id === this.profileId());
    protected readonly actions = computed(() => (this.currentProfile() ? this.factors : null));
    protected readonly factorForm = this.factors.factorForm;
    protected readonly editorVisible = this.factors.isFactorEditorVisible;
    protected readonly editingFactorId = this.state.editingFactorId;
    protected readonly isSaving = this.state.isSavingFactor;
    protected readonly isBusy = this.state.isProfileMutationPending;
    protected readonly factorError = this.state.factorError;
    protected readonly title = computed(() => {
        if (this.editingFactorId() !== null) {
            return 'CYCLE_TRACKING.EDIT_FACTOR';
        }
        return this.editorVisible() && this.items().length > 0 ? 'CYCLE_TRACKING.ADD_FACTOR' : 'CYCLE_TRACKING.FACTORS_TITLE';
    });
    protected readonly notesError = computed(() => {
        const field = this.factorForm.notes();
        return field.touched() && field.errors().some(error => error.kind === 'notesTooLong')
            ? 'CYCLE_TRACKING.FACTOR_NOTES_TOO_LONG'
            : null;
    });
    protected readonly endDateError = computed(() => {
        const field = this.factorForm.endDate();
        return field.touched() && field.errors().some(error => error.kind === 'dateOrder') ? 'CYCLE_TRACKING.FACTOR_DATE_ORDER' : null;
    });

    public constructor() {
        let initial = true;
        afterRenderEffect(() => {
            const visible = this.editorVisible();
            if (initial) {
                initial = false;
                return;
            }
            untracked(() => {
                if (visible) {
                    this.factorForm.type().focusBoundControl();
                } else {
                    this.addButton()?.focus();
                }
            });
        });
    }

    protected submitFactor(): void {
        if (this.editorVisible()) {
            void this.actions()?.submitFactorAsync();
        }
    }
}

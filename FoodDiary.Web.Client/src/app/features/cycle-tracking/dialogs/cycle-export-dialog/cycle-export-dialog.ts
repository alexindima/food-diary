import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDateInputComponent } from 'fd-ui-kit/date-input/fd-ui-date-input';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogShellComponent } from 'fd-ui-kit/dialog-shell/fd-ui-dialog-shell';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';

import { CycleExportFacade } from '../../lib/cycle-export.facade';
import { CycleExportCodeFieldsComponent } from './cycle-export-code-fields';

@Component({
    selector: 'fd-cycle-export-dialog',
    imports: [
        FormField,
        FdUiFormDirective,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiDateInputComponent,
        FdUiDialogFooterDirective,
        FdUiDialogShellComponent,
        FdUiFormErrorComponent,
        FdUiInputComponent,
        CycleExportCodeFieldsComponent,
    ],
    templateUrl: './cycle-export-dialog.html',
    styleUrl: './cycle-export-dialog.scss',
    providers: [CycleExportFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleExportDialogComponent {
    protected readonly flow = inject(CycleExportFacade);
    protected readonly title = this.flow.data.sensitive ? 'CYCLE_TRACKING.SENSITIVE_EXPORT_TITLE' : 'CYCLE_TRACKING.EXPORT_CYCLE';
    protected readonly rangeHint = computed(() =>
        this.flow.awaitingCode() ? 'CYCLE_TRACKING.EXPORT_CODE_PRIVATE' : 'CYCLE_TRACKING.EXPORT_RANGE_HINT',
    );
    protected readonly showContents = computed(() => this.flow.data.sensitive && !this.flow.awaitingCode());
}

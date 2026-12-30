import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import type { CycleExportCodeRequest } from '../../../../shared/models/export.models';
import { CycleExportFacade } from '../../lib/cycle-export.facade';

@Component({
    selector: 'fd-cycle-export-code-fields',
    imports: [FormField, TranslatePipe, FdUiButtonComponent, FdUiInputComponent, FdUiSegmentedToggleComponent, FdUiFormErrorComponent],
    templateUrl: './cycle-export-code-fields.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { class: 'fd-stack fd-gap-card-section' },
})
export class CycleExportCodeFieldsComponent {
    protected readonly flow = inject(CycleExportFacade);
    protected readonly options: Array<FdUiSegmentedToggleOption<CycleExportCodeRequest['channel']>> = [
        { value: 'email', labelKey: 'CYCLE_TRACKING.EXPORT_CHANNEL_EMAIL' },
        { value: 'telegram', labelKey: 'CYCLE_TRACKING.EXPORT_CHANNEL_TELEGRAM' },
    ];
}

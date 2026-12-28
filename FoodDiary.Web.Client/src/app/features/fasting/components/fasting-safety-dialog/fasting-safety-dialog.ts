import { ChangeDetectionStrategy, Component, computed, inject, type Signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiDialogShellComponent } from 'fd-ui-kit/dialog-shell/fd-ui-dialog-shell';
import { FdUiInlineAlertComponent } from 'fd-ui-kit/inline-alert/fd-ui-inline-alert';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import type { FastingPlanSelection } from '../../lib/fasting-plan';
import { scheduleFor } from '../fasting-protocol-dialog/fasting-schedule';
import { FastingScheduleSummaryComponent } from '../fasting-protocol-dialog/fasting-schedule-summary';

export type FastingSafetyDialogResult = 'confirm' | 'cancel' | 'close';

export type FastingSafetyDialogData = {
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    tone?: 'warning' | 'danger';
    preview?: {
        plan: FastingPlanSelection;
        start: Date | undefined;
        now: Signal<Date>;
        timeZone: Signal<string | undefined>;
    };
};

@Component({
    selector: 'fd-fasting-safety-dialog',
    imports: [
        FastingScheduleSummaryComponent,
        FdUiDialogShellComponent,
        FdUiDialogFooterDirective,
        FdUiButtonComponent,
        FdUiInlineAlertComponent,
        TranslatePipe,
    ],
    templateUrl: './fasting-safety-dialog.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingSafetyDialogComponent {
    protected readonly data = inject<FastingSafetyDialogData>(FD_UI_DIALOG_DATA);
    private readonly dialogRef = inject<FdUiDialogRef<FastingSafetyDialogComponent, FastingSafetyDialogResult>>(FdUiDialogRef);
    private readonly language = injectCurrentLanguage();

    protected readonly schedule = computed(() => {
        const preview = this.data.preview;
        if (preview === undefined) {
            return null;
        }
        const now = preview.now();
        return scheduleFor(preview.plan, preview.start ?? now, now, {
            language: this.language(),
            timeZone: preview.timeZone(),
            absoluteDates: true,
        });
    });

    protected onConfirm(): void {
        this.dialogRef.close('confirm');
    }

    protected dismiss(): void {
        this.dialogRef.close((this.data.confirmLabel ?? '') === '' ? 'close' : 'cancel');
    }
}

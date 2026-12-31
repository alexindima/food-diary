import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiDialogShellComponent } from 'fd-ui-kit/dialog-shell/fd-ui-dialog-shell';

export type PremiumManageDialogData = {
    readonly renewalEnabled: boolean | null;
    readonly messageKey: string;
};

@Component({
    selector: 'fd-premium-manage-dialog',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiDialogFooterDirective, FdUiDialogShellComponent],
    templateUrl: './premium-manage-dialog.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PremiumManageDialogComponent {
    protected readonly ref = inject(FdUiDialogRef<PremiumManageDialogComponent, boolean>);
    protected readonly data = inject<PremiumManageDialogData>(FD_UI_DIALOG_DATA);
}

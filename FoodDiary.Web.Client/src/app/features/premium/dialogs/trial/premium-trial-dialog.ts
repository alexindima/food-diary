import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiDialogShellComponent } from 'fd-ui-kit/dialog-shell/fd-ui-dialog-shell';

@Component({
    selector: 'fd-premium-trial-dialog',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiDialogFooterDirective, FdUiDialogShellComponent],
    templateUrl: './premium-trial-dialog.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PremiumTrialDialogComponent {
    protected readonly ref = inject(FdUiDialogRef<PremiumTrialDialogComponent, boolean>);
}

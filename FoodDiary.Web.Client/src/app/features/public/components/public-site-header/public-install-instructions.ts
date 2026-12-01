import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiDialogComponent } from 'fd-ui-kit';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';

@Component({
    selector: 'fd-public-install-instructions',
    imports: [FdUiDialogComponent, TranslatePipe],
    templateUrl: './public-install-instructions.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicInstallInstructionsComponent {
    protected readonly platform = inject<'android' | 'ios'>(FD_UI_DIALOG_DATA);
}

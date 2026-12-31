import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';

@Component({
    selector: 'fd-user-manage-password-success-dialog',
    imports: [TranslatePipe, FdUiDialogComponent, FdUiDialogFooterDirective, FdUiButtonComponent],
    templateUrl: './password-success-dialog.html',
    styleUrl: '../profile-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PasswordSuccessDialogComponent {
    private readonly dialogRef = inject(FdUiDialogRef<PasswordSuccessDialogComponent>);

    protected close(): void {
        this.dialogRef.close();
    }
}

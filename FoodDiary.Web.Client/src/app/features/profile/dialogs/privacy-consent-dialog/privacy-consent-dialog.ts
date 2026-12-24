import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA, FdUiButtonComponent, FdUiDialogComponent, FdUiDialogFooterDirective, FdUiDialogRef } from 'fd-ui-kit';

export type PrivacyConsentDialogData = {
    titleKey: string;
    messageKeys: readonly string[];
    confirmKey?: string;
};

@Component({
    selector: 'fd-privacy-consent-dialog',
    imports: [FdUiDialogComponent, FdUiDialogFooterDirective, FdUiButtonComponent, TranslatePipe],
    templateUrl: './privacy-consent-dialog.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PrivacyConsentDialogComponent {
    protected readonly data = inject<PrivacyConsentDialogData>(FD_UI_DIALOG_DATA);
    protected readonly dialogRef = inject(FdUiDialogRef<PrivacyConsentDialogComponent, boolean>);
}

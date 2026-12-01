import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedDatePipe } from '../../../../shared/i18n/localized-date.pipe';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { DashboardHydrationHistory } from '../../../../shared/models/dashboard.data';

@Component({
    selector: 'fd-hydration-details-dialog',
    imports: [TranslatePipe, LocalizedDatePipe, LocalizedNumberPipe, FdUiButtonComponent, FdUiDialogComponent, FdUiDialogFooterDirective],
    templateUrl: './hydration-details-dialog.html',
    styleUrl: './hydration-details-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HydrationDetailsDialogComponent {
    protected readonly dialogRef = inject<FdUiDialogRef<HydrationDetailsDialogComponent, boolean>>(FdUiDialogRef);
    protected readonly data = inject<{ total: number; history?: DashboardHydrationHistory | null }>(FD_UI_DIALOG_DATA);
    protected readonly language = injectCurrentLanguage();
}

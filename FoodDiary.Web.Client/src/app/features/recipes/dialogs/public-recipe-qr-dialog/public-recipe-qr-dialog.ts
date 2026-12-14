import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiDialogComponent } from 'fd-ui-kit';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { renderSVG } from 'uqr';

const QR_QUIET_ZONE = 4;

@Component({
    selector: 'fd-public-recipe-qr-dialog',
    imports: [FdUiDialogComponent, TranslatePipe],
    templateUrl: './public-recipe-qr-dialog.html',
    styleUrl: './public-recipe-qr-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicRecipeQrDialogComponent {
    private readonly data = inject<{ url: string }>(FD_UI_DIALOG_DATA);

    protected readonly qrImage = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
        renderSVG(this.data.url, { border: QR_QUIET_ZONE, ecc: 'M', boostEcc: false }),
    )}`;
}

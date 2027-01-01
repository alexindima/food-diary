import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';

import { BarcodeCameraComponent } from './barcode-camera';

@Component({
    selector: 'fd-barcode-scanner',
    imports: [TranslatePipe, FdUiDialogComponent, BarcodeCameraComponent],
    templateUrl: './barcode-scanner.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BarcodeScannerComponent {
    private readonly dialogRef = inject(FdUiDialogRef<BarcodeScannerComponent, string | null>);
    protected readonly cancellation = new AbortController();

    protected close(code: string | null = null): void {
        this.cancellation.abort();
        this.dialogRef.close(code);
    }
}

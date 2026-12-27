import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { FdUiDialogBodyScrollInset } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiDialogShellComponent } from 'fd-ui-kit/dialog-shell/fd-ui-dialog-shell';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { FdUiToastHostComponent } from 'fd-ui-kit/toast/fd-ui-toast-host';

@Component({
    selector: 'fd-cycle-journal-dialog',
    imports: [TranslatePipe, FdUiDialogShellComponent, FdUiToastHostComponent],
    templateUrl: './cycle-journal-dialog.html',
    styleUrl: './cycle-journal-dialog.scss',
    // The app-level toast host is inert while the journal is open.
    providers: [FdUiToastService],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleJournalDialogComponent {
    public readonly title = input.required<string>();
    public readonly bodyScrollInset = input<FdUiDialogBodyScrollInset>('default');
    public readonly busy = input(false);
}

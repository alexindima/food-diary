import { ChangeDetectionStrategy, Component, model } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { FdUiToastHostComponent } from 'fd-ui-kit/toast/fd-ui-toast-host';

const journalTabs = [
    { id: 'days', label: 'CYCLE_JOURNAL.TAB_DAYS' },
    { id: 'periods', label: 'CYCLE_JOURNAL.TAB_PERIODS' },
    { id: 'forecast', label: 'CYCLE_JOURNAL.TAB_FORECAST' },
    { id: 'factors', label: 'CYCLE_JOURNAL.TAB_FACTORS' },
    { id: 'nutrition', label: 'CYCLE_JOURNAL.TAB_NUTRITION' },
    { id: 'export', label: 'CYCLE_JOURNAL.TAB_EXPORT' },
] as const;

export type JournalTab = (typeof journalTabs)[number]['id'];

@Component({
    selector: 'fd-cycle-journal-dialog',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiDialogComponent, FdUiToastHostComponent],
    templateUrl: './cycle-journal-dialog.html',
    styleUrl: './cycle-journal-dialog.scss',
    // The app-level toast host is inert while the journal is open.
    providers: [FdUiToastService],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleJournalDialogComponent {
    public readonly tab = model.required<JournalTab>();
    protected readonly tabs = journalTabs;
}

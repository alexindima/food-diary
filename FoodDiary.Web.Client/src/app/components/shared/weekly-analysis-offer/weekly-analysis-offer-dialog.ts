import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCheckboxComponent, FdUiDialogComponent, FdUiDialogFooterDirective, FdUiDialogRef } from 'fd-ui-kit';

import { WeeklyAnalysisOfferFacade } from './weekly-analysis-offer.facade';

@Component({
    selector: 'fd-weekly-analysis-offer-dialog',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiCheckboxComponent, FdUiDialogComponent, FdUiDialogFooterDirective],
    templateUrl: './weekly-analysis-offer-dialog.html',
    styleUrl: './weekly-analysis-offer-dialog.scss',
    providers: [WeeklyAnalysisOfferFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeeklyAnalysisOfferDialogComponent {
    protected readonly vm = inject(WeeklyAnalysisOfferFacade);
    private readonly ref = inject(FdUiDialogRef<WeeklyAnalysisOfferDialogComponent, boolean>);

    public constructor() {
        effect(() => {
            this.ref.disableClose = this.vm.busy();
            if (!this.vm.current()) {
                this.ref.close(false);
            }
        });
    }

    protected close(): void {
        if (!this.vm.busy()) {
            this.ref.close(this.vm.saved());
        }
    }
}

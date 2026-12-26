import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import { CyclePrivacyFacade } from '../../../cycle-tracking/contracts/cycle-privacy';

@Component({
    selector: 'fd-privacy-cycle-data',
    imports: [NgOptimizedImage, TranslatePipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './privacy-cycle-data.html',
    styleUrl: './privacy-cycle-data.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PrivacyCycleDataComponent {
    protected readonly cycle = inject(CyclePrivacyFacade);
    public readonly accountBusy = input.required<boolean>();
    protected readonly busy = computed(() => this.accountBusy() || this.cycle.busy());
    protected readonly exports = [
        { kind: 'standard', icon: 'download', title: 'PRIVACY_CHOICES.CYCLE_STANDARD', description: 'CYCLE_JOURNAL.STANDARD_CSV' },
        { kind: 'sensitive', icon: 'lock', title: 'PRIVACY_CHOICES.CYCLE_EXTENDED', description: 'CYCLE_JOURNAL.EXTENDED_CSV' },
    ] as const;
}

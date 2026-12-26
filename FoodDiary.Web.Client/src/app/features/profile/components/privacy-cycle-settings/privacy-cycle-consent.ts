import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiFocusWhenDirective, FdUiIconComponent, FdUiStatusBadgeComponent, FdUiSwitchComponent } from 'fd-ui-kit';

import { CyclePrivacyFacade } from '../../../cycle-tracking/contracts/cycle-privacy';

@Component({
    selector: 'fd-privacy-cycle-consent',
    imports: [NgOptimizedImage, TranslatePipe, FdUiFocusWhenDirective, FdUiIconComponent, FdUiStatusBadgeComponent, FdUiSwitchComponent],
    templateUrl: './privacy-cycle-consent.html',
    styleUrl: './privacy-cycle-consent.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PrivacyCycleConsentComponent {
    protected readonly cycle = inject(CyclePrivacyFacade);
    public readonly nutrition = input.required<boolean>();
    public readonly fertility = input.required<boolean>();
    public readonly accountBusy = input.required<boolean>();
    public readonly openOnArrival = input(false);
    protected readonly disabled = computed(() => this.accountBusy() || this.cycle.busy() || !this.cycle.healthAllowed());
}

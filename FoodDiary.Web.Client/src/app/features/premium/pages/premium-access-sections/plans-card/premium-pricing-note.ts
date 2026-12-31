import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { BillingPlan } from '../../../../../shared/models/billing.models';

@Component({
    selector: 'fd-premium-pricing-note',
    imports: [FdUiButtonComponent, FdUiIconComponent, TranslatePipe],
    templateUrl: './premium-pricing-note.html',
    styleUrl: './premium-pricing-note.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PremiumPricingNoteComponent {
    public readonly stars = input(false);
    public readonly unavailable = input(false);
    public readonly priced = input(false);
    public readonly plan = input<BillingPlan>();
    public readonly savings = input<string | null>();
    public readonly retryPrices = output();
    public readonly readTerms = output();
    protected readonly termsKey = computed(() =>
        this.plan() === 'yearly' ? 'PREMIUM_PRICING.BILLED_YEARLY' : 'PREMIUM_PRICING.BILLED_MONTHLY',
    );
}

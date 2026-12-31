import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { BillingPlan } from '../../../../../shared/models/billing.models';
import { formatPremiumPlanPrice, type PremiumPriceComparison } from '../../../lib/paddle-price-preview.mapper';
import type { PremiumPlanPrice } from '../../../models/premium-plan-price';

@Component({
    selector: 'fd-premium-plan-price',
    imports: [FdUiIconComponent, TranslatePipe],
    templateUrl: './premium-plan-price.html',
    styleUrl: './premium-plan-price.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PremiumPlanPriceComponent {
    public readonly plan = input.required<BillingPlan>();
    public readonly price = input<PremiumPlanPrice | null>(null);
    public readonly comparison = input<PremiumPriceComparison | null>(null);
    public readonly selected = input(false);
    public readonly stars = input(false);
    public readonly starsPrice = input<number | null>(null);
    public readonly loading = input(false);
    protected readonly amount = computed(() => formatPremiumPlanPrice(this.price()));
    protected readonly nameKey = computed(() => (this.plan() === 'monthly' ? 'PREMIUM_PRICING.MONTH' : 'PREMIUM_PRICING.YEAR'));
    protected readonly yearlyComparison = computed(() => (this.plan() === 'yearly' ? this.comparison() : null));
    protected readonly periodKey = computed(() =>
        this.plan() === 'monthly' ? 'PREMIUM_PAGE.PLANS.PRICE_MONTHLY_PERIOD' : 'PREMIUM_PAGE.PLANS.PRICE_YEARLY_PERIOD',
    );
}

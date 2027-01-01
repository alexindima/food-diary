import { ChangeDetectionStrategy, Component, computed, input, model, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardContentDirective, type FdUiCardLoading, FdUiCardSkeletonDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiSelectComponent } from 'fd-ui-kit/select/fd-ui-select';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import type { BillingPlan, BillingProvider } from '../../../../../shared/models/billing.models';
import { comparePremiumPlanPrices, formatPremiumPlanPrice } from '../../../lib/paddle-price-preview.mapper';
import type { PremiumPlanPrices } from '../../../models/premium-plan-price';
import type { PremiumCheckoutRequest, PremiumPlanCardViewModel } from '../../premium-access/premium-access-lib/premium-access.types';
import { PremiumPlanPriceComponent } from './premium-plan-price';
import { PremiumPricingNoteComponent } from './premium-pricing-note';

@Component({
    selector: 'fd-premium-plans-card',
    imports: [
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiSelectComponent,
        PremiumPlanPriceComponent,
        PremiumPricingNoteComponent,
        SkeletonComponent,
        TranslatePipe,
    ],
    templateUrl: './premium-plans-card.html',
    styleUrl: './premium-plans-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PremiumPlansCardComponent {
    private readonly language = injectCurrentLanguage();

    public readonly cards = input.required<PremiumPlanCardViewModel[]>();
    public readonly loading = input<FdUiCardLoading>('idle');
    public readonly renewal = input(false);
    public readonly prices = input<PremiumPlanPrices>({});
    public readonly pricesLoading = input(false);
    public readonly pricesUnavailable = input(false);
    public readonly starsPrice = input<number | null>(null);
    public readonly preferTrial = input(false);
    public readonly checkoutBlocked = input(false);
    public readonly checkout = output<PremiumCheckoutRequest>();
    public readonly retryPrices = output();
    public readonly readTerms = output();

    public readonly preferredProvider = model<BillingProvider | null>(null);
    protected readonly preferredPlan = signal<BillingPlan | null>(null);
    protected readonly providers = computed(() => {
        const labels = new Map(this.cards().flatMap(card => card.providerOptions.map(option => [option.provider, option.label] as const)));
        return Array.from(labels, ([value, label]) => ({ value, label }));
    });
    protected readonly showProviderChoices = computed(() => this.providers().length > 1);
    protected readonly provider = computed(
        () => this.providers().find(option => option.value === this.preferredProvider())?.value ?? this.providers()[0]?.value,
    );
    protected readonly stars = computed(() => this.provider()?.toLowerCase() === 'telegramstars');
    protected readonly paddle = computed(() => this.provider()?.toLowerCase() === 'paddle');
    protected readonly showLoading = computed(() => this.paddle() && this.pricesLoading());
    protected readonly showUnavailable = computed(() => this.paddle() && this.pricesUnavailable());
    protected readonly preview = computed<PremiumPlanPrices>(() =>
        this.paddle() && !this.showUnavailable() && !this.showLoading() ? this.prices() : {},
    );
    protected readonly comparison = computed(() => comparePremiumPlanPrices(this.preview(), this.language()));
    protected readonly availablePlans = computed(() =>
        this.cards().filter(card => card.providerOptions.some(option => option.provider === this.provider())),
    );
    protected readonly selectedPlan = computed(() => {
        const plans = this.availablePlans();
        const preferred = plans.find(card => card.plan === this.preferredPlan());
        const featured = this.paddle() ? plans.find(card => card.isFeatured) : undefined;
        return preferred ?? featured ?? plans[0];
    });
    protected readonly processing = computed(() => this.cards().some(card => card.isLoading));
    protected readonly checkoutDisabled = computed(() => this.checkoutBlocked() || this.processing() || this.selectedPlan() === undefined);
    protected readonly checkoutDisabledReasonKey = computed(() =>
        this.checkoutBlocked() ? 'DISABLED_HINTS.OPERATION_BUSY' : 'DISABLED_HINTS.CHECKOUT_IN_PROGRESS',
    );
    protected readonly heading = computed(() => {
        if (this.stars()) {
            return 'PREMIUM_PRICING.TELEGRAM';
        }
        if (this.renewal()) {
            return 'PREMIUM_PRICING.RENEWAL';
        }
        return this.preferTrial() ? 'PREMIUM_PRICING.PAID_PLANS' : 'PREMIUM_PAGE.PLANS.TITLE';
    });
    protected readonly savings = computed(() => (this.selectedPlan()?.plan === 'yearly' ? this.comparison()?.annualSavings : null));
    protected readonly amount = computed(() => {
        const current = this.selectedPlan();
        return current === undefined ? undefined : formatPremiumPlanPrice(this.preview()[current.plan]);
    });
    protected readonly checkoutKey = computed(() => {
        if (this.stars()) {
            return 'PREMIUM_PAGE.STARS.SUBSCRIBE';
        }
        if (this.amount() !== undefined) {
            return this.renewal() ? 'PREMIUM_PRICING.RESUME_FOR' : 'PREMIUM_PRICING.SUBSCRIBE_FOR';
        }
        return this.selectedPlan()?.actionKey ?? 'PREMIUM_PAGE.PLANS.TITLE';
    });

    protected subscribe(): void {
        const card = this.selectedPlan();
        const provider = this.provider();
        if (card !== undefined && provider !== undefined && !this.checkoutDisabled()) {
            this.checkout.emit({ plan: card.plan, provider });
        }
    }
}

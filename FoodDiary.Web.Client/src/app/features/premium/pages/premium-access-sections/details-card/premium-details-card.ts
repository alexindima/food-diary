import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardTitleDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { BillingOverview } from '../../../../../shared/models/billing.models';
import type { PremiumOverviewCardViewModel } from '../../premium-access/premium-access-lib/premium-access.types';

@Component({
    selector: 'fd-premium-details-card',
    imports: [FdUiCardTitleDirective, FdUiCardComponent, FdUiButtonComponent, FdUiIconComponent, TranslatePipe, RouterLink],
    templateUrl: './premium-details-card.html',
    styleUrl: './premium-details-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PremiumDetailsCardComponent {
    public readonly vm = input.required<PremiumOverviewCardViewModel>();
    public readonly account = input.required<BillingOverview>();
    public readonly paymentPending = input(false);
    public readonly portalLoading = input(false);
    public readonly manageBilling = output();
    public readonly readSupport = output();

    protected readonly accountAction = computed(() => {
        const reason = this.reason();
        if (reason === 'EMAIL') {
            return { path: '/profile', query: null, label: 'PREMIUM_PAGE.DETAILS.PROFILE' };
        }
        if (reason === 'TELEGRAM') {
            return { path: '/auth/telegram', query: { returnUrl: '/premium' }, label: 'PREMIUM_PAGE.DETAILS.LINK_TELEGRAM' };
        }
        return null;
    });
    protected readonly portal = computed(() => !this.paymentPending() && this.vm().showManageBilling);
    protected readonly details = computed(() => {
        if (this.paymentPending()) {
            return [];
        }
        if (this.vm().checkoutBlockReason === 'checkout_pending') {
            return this.vm().details;
        }
        if (this.vm().isFreePlan || (this.vm().state === 'trial' && this.account().premiumTrialActive)) {
            return [];
        }
        return this.vm().details;
    });
    protected readonly reason = computed(() => {
        const vm = this.vm();
        if (this.paymentPending()) {
            return 'PENDING';
        }
        if (vm.checkoutBlockReason === 'checkout_pending') {
            return 'RESERVED';
        }
        if (vm.checkoutBlockReason === 'email_required') {
            return 'EMAIL';
        }
        if (vm.checkoutBlockReason === 'telegram_required') {
            return 'TELEGRAM';
        }
        if (vm.state === 'manual') {
            return 'MANUAL';
        }
        if (this.details().length === 0) {
            return 'UNAVAILABLE';
        }
        return null;
    });
    protected readonly isStars = computed(() => this.account().subscriptionProvider?.toLowerCase() === 'telegramstars');
}

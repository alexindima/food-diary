import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardContentDirective, type FdUiCardLoading, FdUiCardSkeletonDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import type { BillingOverview } from '../../../../../shared/models/billing.models';
import { PremiumCancellationActionsComponent } from '../../../components/cancellation-actions/premium-cancellation-actions';
import type { PremiumOverviewCardViewModel } from '../../premium-access/premium-access-lib/premium-access.types';
import { premiumHeadline, premiumHint, premiumTag } from './premium-hero';

@Component({
    selector: 'fd-premium-overview-card',
    imports: [
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        NgOptimizedImage,
        SkeletonComponent,
        PremiumCancellationActionsComponent,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiIconComponent,
        TranslatePipe,
    ],
    templateUrl: './premium-overview-card.html',
    styleUrl: './premium-overview-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PremiumOverviewCardComponent {
    public readonly viewModel = input.required<PremiumOverviewCardViewModel>();
    public readonly portalLoading = input(false);
    public readonly trialLoading = input(false);
    public readonly paymentPending = input(false);
    public readonly checking = input(false);
    public readonly resuming = input(false);
    public readonly startTrialBlocked = input(false);
    public readonly loading = input<FdUiCardLoading>('idle');
    public readonly overview = input.required<BillingOverview | null>();
    public readonly plansAvailable = input(false);
    public readonly plansRegionId = input<string | null>(null);
    public readonly overviewChanged = output<BillingOverview>();
    public readonly manageBilling = output();
    public readonly startTrial = output();
    public readonly resumeSubscription = output();
    public readonly readSupport = output();
    public readonly resumeCheckout = output();
    public readonly checkPayment = output();

    protected readonly pending = computed(() => this.paymentPending() || this.viewModel().checkoutBlockReason === 'checkout_pending');
    protected readonly awaitingRenewal = computed(() => this.viewModel().checkoutBlockReason === 'renewal_pending');
    protected readonly manageableAccount = computed(() => (!this.pending() || this.awaitingRenewal() ? this.overview() : null));
    protected readonly tag = computed(() => premiumTag(this.viewModel(), this.overview(), this.paymentPending()));
    protected readonly headline = computed(() => premiumHeadline(this.viewModel(), this.overview(), this.paymentPending()));
    protected readonly hint = computed(() => premiumHint(this.viewModel(), this.overview(), this.paymentPending()));
    protected readonly showPeriod = computed(
        () => !this.pending() && Boolean(this.viewModel().currentPeriodEndLabel) && !this.viewModel().isFreePlan,
    );
    protected readonly showTrial = computed(() => this.viewModel().showStartTrial && !this.pending() && !this.viewModel().paymentIssue);
    protected readonly showPlans = computed(
        () => this.plansAvailable() && !this.showTrial() && !this.pending() && !this.viewModel().paymentIssue,
    );
    protected readonly showManage = computed(() => {
        const vm = this.viewModel();
        return (
            !this.pending() &&
            vm.showManageBilling &&
            (vm.paymentIssue || (this.overview()?.cancellationAvailable !== true && !this.showPlans() && !this.showTrial()))
        );
    });
    protected readonly help = computed(
        () =>
            !this.pending() &&
            !this.showManage() &&
            !this.showPlans() &&
            !this.showTrial() &&
            (this.overview()?.cancellationAvailable !== true || this.viewModel().paymentIssue),
    );
    protected readonly resumeKey = computed(() =>
        this.viewModel().subscriptionEnded && !this.viewModel().expiredTrial
            ? 'PREMIUM_PAGE.OVERVIEW.RESUME_ACTION'
            : 'PREMIUM_PAGE.PLANS.TITLE',
    );
}

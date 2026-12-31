import type { BillingOverview } from '../../../../../shared/models/billing.models';
import type { PremiumOverviewCardViewModel } from '../../premium-access/premium-access-lib/premium-access.types';
import { getPremiumProviderLabel } from '../../premium-access/premium-access-lib/premium-access-view.mapper';

const hero = 'PREMIUM_PAGE.HERO.';
const lastFewDays = 4;
type PremiumTag = { key: string; providerSuffix: string };

export function premiumTag(vm: PremiumOverviewCardViewModel, account: BillingOverview | null, pending: boolean): PremiumTag {
    if (pending) {
        return { key: 'PREMIUM_PAGE.STATUS.PROCESSING', providerSuffix: '' };
    }
    if (account !== null && vm.checkoutBlockReason === 'checkout_pending') {
        const provider = account.subscriptionProvider?.toLowerCase();
        const paddle = provider === 'paddle' && (account.plan === 'monthly' || account.plan === 'yearly');
        const stars = provider === 'telegramstars' && account.plan === 'monthly';
        if (paddle || stars) {
            return { key: planTitle(account), providerSuffix: ` · ${getPremiumProviderLabel(provider)}` };
        }
    }
    return { key: vm.badges.statusLabelKey, providerSuffix: '' };
}

export function premiumHeadline(vm: PremiumOverviewCardViewModel, account: BillingOverview | null, pending: boolean): string {
    if (pending) {
        return hero + (vm.checkoutBlockReason === 'renewal_pending' ? 'RENEWING' : 'CHECKING');
    }
    if (vm.checkoutBlockReason === 'checkout_pending') {
        return `${hero}UNFINISHED`;
    }
    if (vm.paymentIssue) {
        return `${hero}PAYMENT`;
    }
    return accessTitle(vm, account);
}
function accessTitle(vm: PremiumOverviewCardViewModel, account: BillingOverview | null): string {
    switch (vm.state) {
        case 'expired': {
            return hero + (vm.expiredTrial ? 'TRIAL_ENDED' : 'EXPIRED');
        }
        case 'paused': {
            return `${hero}PAUSED`;
        }
        case 'trial': {
            return trialTitle(vm.trialDaysLeft);
        }
        case 'paid': {
            return planTitle(account);
        }
        case 'free': {
            return vm.showStartTrial ? 'PREMIUM_PAGE.OVERVIEW.TRIAL_OFFER_TITLE' : `${hero}DISCOVER`;
        }
        case 'manual': {
            return `${hero}ACTIVE`;
        }
    }
}
function planTitle(account: BillingOverview | null): string {
    if (account?.subscriptionProvider?.toLowerCase() === 'telegramstars') {
        return 'PREMIUM_PAGE.STARS.TITLE';
    }
    if (account?.plan === 'monthly') {
        return `${hero}MONTH`;
    }
    return hero + (account?.plan === 'yearly' ? 'YEAR' : 'ACTIVE');
}
function trialTitle(days: number | null): string {
    if (days === null || days < 1) {
        return 'PREMIUM_PAGE.OVERVIEW.TRIAL_STATE';
    }
    if (days === 1) {
        return `${hero}DAY`;
    }
    return hero + (days <= lastFewDays ? 'FEW_DAYS' : 'DAYS');
}
export function premiumHint(vm: PremiumOverviewCardViewModel, account: BillingOverview | null, pending: boolean): string | null {
    if (pending) {
        return `${hero}WAIT_HINT`;
    }
    if (vm.checkoutBlockReason === 'checkout_pending') {
        return hero + (vm.pendingCheckoutUntilLabel !== null ? 'RESERVED_UNTIL' : 'RESERVED');
    }
    if (vm.paymentIssue || vm.state === 'paused') {
        return vm.hintKey;
    }
    if (vm.subscriptionEnded) {
        return `${hero}SAVED`;
    }
    if (vm.showStartTrial) {
        return 'PREMIUM_PAGE.OVERVIEW.TRIAL_NO_CHARGES';
    }
    return accessHint(vm, account?.renewalEnabled === true);
}
function accessHint(vm: PremiumOverviewCardViewModel, renewalEnabled: boolean): string | null {
    if (vm.state === 'trial') {
        return renewalEnabled ? `${hero}TRIAL_RENEWS` : `${hero}TRIAL_HINT`;
    }
    if (vm.accessActive && vm.copyState.showRenewalOffNotice) {
        return 'PREMIUM_PAGE.BANNERS.CANCEL_AT_PERIOD_END_MESSAGE';
    }
    if (vm.accessActive && vm.currentPeriodEndLabel !== null && (renewalEnabled || vm.showManageBilling)) {
        return null;
    }
    return vm.hintKey;
}

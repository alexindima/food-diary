import type { BillingOverview } from '../../../../../shared/models/billing.models';
import type { PremiumAccessState } from './premium-access.types';

/** Legacy servers have no access summary. A live paid agreement takes precedence over the local trial window. */
export function premiumAccessState(overview: BillingOverview | null, isPremium: boolean): PremiumAccessState {
    const state = overview?.accessState ?? '';
    switch (state) {
        case 'paid':
        case 'manual':
        case 'trial':
        case 'expired':
        case 'paused':
        case 'free': {
            return state;
        }
        default: {
            return legacyAccessState(overview, isPremium);
        }
    }
}

function legacyAccessState(overview: BillingOverview | null, isPremium: boolean): PremiumAccessState {
    const status = overview?.subscriptionStatus;
    if (status === 'paused') {
        return 'paused';
    }
    if (!isPremium) {
        return status === 'active' || status === 'canceled' || hasExpiredPeriod(overview) ? 'expired' : 'free';
    }
    return legacyPremiumState(overview);
}

function legacyPremiumState(overview: BillingOverview | null): PremiumAccessState {
    const status = overview?.subscriptionStatus;
    if (status === 'trialing' || (status !== 'active' && overview?.premiumTrialActive === true)) {
        return 'trial';
    }
    return status === null || status === undefined ? 'manual' : 'paid';
}

function hasExpiredPeriod(overview: BillingOverview | null): boolean {
    if (overview === null || (overview.subscriptionStatus !== null && overview.subscriptionStatus !== 'pending_checkout')) {
        return false;
    }
    return (
        overview.premiumTrialEndUtc !== null ||
        (overview.subscriptionStatus === 'pending_checkout' && overview.currentPeriodEndUtc !== null)
    );
}

export function hasEndedTrial(overview: BillingOverview | null): boolean {
    // A past local trial remains on the profile through subsequent paid subscriptions
    // and provider changes. Only use its dates when no provider agreement is involved.
    return (
        overview !== null &&
        !overview.isPremium &&
        overview.subscriptionProvider === null &&
        overview.subscriptionStatus === null &&
        overview.premiumTrialEndUtc !== null
    );
}

export function premiumPeriodEnd(overview: BillingOverview | null): string | null {
    if (overview === null) {
        return null;
    }
    const state = premiumAccessState(overview, overview.isPremium);
    if ((state === 'trial' && overview.premiumTrialActive) || hasEndedTrial(overview)) {
        return overview.premiumTrialEndUtc ?? overview.currentPeriodEndUtc;
    }
    return overview.currentPeriodEndUtc;
}

export function premiumCheckoutBlock(overview: BillingOverview | null): string | null {
    if (overview === null) {
        return null;
    }
    // A null reason from a current API is authoritative even for an old pending checkout.
    if (typeof overview.accessState === 'string' || typeof overview.checkoutBlockReason === 'string') {
        return overview.checkoutBlockReason ?? null;
    }
    const status = overview.subscriptionStatus;
    if (status === 'paused') {
        return 'paused';
    }
    if (isAwaitingStarsRenewal(overview)) {
        return 'renewal_pending';
    }
    if (overview.manageBillingAvailable && ![null, 'canceled', 'pending_checkout'].includes(status)) {
        return 'active';
    }
    return null;
}

function isAwaitingStarsRenewal(overview: BillingOverview): boolean {
    return (
        overview.subscriptionProvider?.toLowerCase() === 'telegramstars' &&
        !overview.isPremium &&
        !overview.cancelAtPeriodEnd &&
        (overview.subscriptionStatus === 'active' || overview.subscriptionStatus === 'past_due')
    );
}

export function isPaymentPending(reason: string | null): boolean {
    return reason === 'payment_pending' || reason === 'renewal_pending';
}

/** Only the server can release an observed checkout. A local deadline just triggers a read. */
export function paymentWaitEnded(previous: string | null, overview: BillingOverview, manualCheck: boolean): boolean {
    const reason = premiumCheckoutBlock(overview);
    if (reason === 'checkout_pending' || isPaymentPending(reason)) {
        return false;
    }
    if (manualCheck) {
        return true;
    }
    if (overview.subscriptionStatus === 'pending_checkout') {
        // A legacy response cannot distinguish an expired reservation from a live one.
        return typeof overview.accessState === 'string';
    }
    return previous === 'checkout_pending' || isPaymentPending(previous);
}

export function canResumeCheckout(overview: BillingOverview | null): boolean {
    if (overview === null || premiumCheckoutBlock(overview) !== 'checkout_pending') {
        return false;
    }
    const provider = overview.subscriptionProvider?.toLowerCase();
    if (!overview.availableProviders.some(value => value.toLowerCase() === provider)) {
        return false;
    }
    return provider === 'paddle'
        ? Boolean(overview.paddleTransactionId?.trim())
        : provider === 'telegramstars' && overview.plan === 'monthly';
}

export function hasConfirmedPayment(overview: BillingOverview): boolean {
    if (overview.subscriptionStatus !== 'active' || !overview.isPremium || isPaymentPending(premiumCheckoutBlock(overview))) {
        return false;
    }
    return typeof overview.accessState !== 'string' || overview.accessState === 'paid';
}

/** Only future boundaries can trigger a refresh. An unchanged, expired agreement must not cause a request loop. */
export function nextPremiumRefresh(overview: BillingOverview, now: number): number | null {
    const orderEnd = premiumCheckoutBlock(overview) === 'checkout_pending' ? overview.pendingCheckoutUntilUtc : null;
    const accessEnd = overview.isPremium ? premiumPeriodEnd(overview) : null;
    const deadlines = [orderEnd, accessEnd].map(value => Date.parse(value ?? '')).filter(time => time > now);
    return deadlines.length === 0 ? null : Math.min(...deadlines);
}

export function matchesPremiumOrder(overview: BillingOverview | null, plan: string | null, provider?: string | null): boolean {
    return (
        typeof provider === 'string' &&
        plan !== null &&
        overview?.plan === plan &&
        overview.subscriptionProvider?.toLowerCase() === provider.toLowerCase()
    );
}

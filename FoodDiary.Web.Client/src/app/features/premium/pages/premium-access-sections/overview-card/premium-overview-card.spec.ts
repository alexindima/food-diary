import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import type { BillingOverview } from '../../../../../shared/models/billing.models';
import { buildPremiumOverviewCardViewModel } from '../../premium-access/premium-access-lib/premium-access-view.mapper';
import { PremiumOverviewCardComponent } from './premium-overview-card';

const activeOverview: BillingOverview = {
    isPremium: true,
    subscriptionStatus: 'active',
    plan: 'monthly',
    subscriptionProvider: 'paddle',
    currentPeriodStartUtc: '2026-11-01T00:00:00Z',
    currentPeriodEndUtc: '2026-12-01T00:00:00Z',
    nextBillingAttemptUtc: '2026-12-01T00:00:00Z',
    cancelAtPeriodEnd: false,
    renewalEnabled: true,
    manageBillingAvailable: true,
    premiumTrialStartUtc: null,
    premiumTrialEndUtc: null,
    premiumTrialActive: false,
    premiumTrialUsed: false,
    canStartPremiumTrial: false,
    provider: 'paddle',
    paddleClientToken: null,
    availableProviders: ['paddle'],
};

describe('Premium access headlines', () => {
    it.each([
        { days: 0, title: 'PREMIUM_PAGE.OVERVIEW.TRIAL_STATE' },
        { days: 1, title: 'PREMIUM_PAGE.HERO.DAY' },
        { days: 4, title: 'PREMIUM_PAGE.HERO.FEW_DAYS' },
        { days: 5, title: 'PREMIUM_PAGE.HERO.DAYS' },
    ])('announces the remaining trial period and renewal with $days days left', async ({ days, title }) => {
        const trial = { ...activeOverview, subscriptionStatus: 'trialing', accessState: 'trial' };
        const fixture = await renderOverviewAsync(trial);
        fixture.componentRef.setInput('viewModel', { ...fixture.componentInstance.viewModel(), trialDaysLeft: days });
        fixture.detectChanges();
        expect(host(fixture).querySelector('h2')?.textContent.trim()).toBe(title);
        expect(host(fixture).textContent).toContain('PREMIUM_PAGE.HERO.TRIAL_RENEWS');
    });

    it.each([
        { accessState: 'expired', title: 'TRIAL_ENDED' },
        { accessState: 'manual', title: 'ACTIVE' },
        { accessState: 'paused', title: 'PAUSED' },
    ] as const)('distinguishes $accessState access from a paid plan', async ({ accessState, title }) => {
        const fixture = await renderOverviewAsync({
            ...activeOverview,
            accessState,
            isPremium: accessState === 'manual',
            subscriptionProvider: null,
            subscriptionStatus: null,
            premiumTrialEndUtc: accessState === 'expired' ? '2026-11-02T00:00:00Z' : null,
            plan: null,
            renewalEnabled: false,
            manageBillingAvailable: false,
        });
        expect(host(fixture).querySelector('h2')?.textContent.trim()).toBe(`PREMIUM_PAGE.HERO.${title}`);
    });

    it('shows the reservation deadline when the provider supplies one', async () => {
        const fixture = await renderOverviewAsync(pendingOrder('monthly', 'Paddle'));
        fixture.componentRef.setInput('viewModel', { ...fixture.componentInstance.viewModel(), pendingCheckoutUntilLabel: 'Dec 1, 2026' });
        fixture.detectChanges();
        expect(host(fixture).textContent).toContain('PREMIUM_PAGE.HERO.RESERVED_UNTIL');
    });
});

describe('Subscription overview actions', () => {
    it.each([
        { plan: 'monthly', provider: 'Paddle', expected: 'PREMIUM_PAGE.HERO.MONTH · Paddle' },
        { plan: 'yearly', provider: 'paddle', expected: 'PREMIUM_PAGE.HERO.YEAR · Paddle' },
        { plan: 'monthly', provider: 'TelegramStars', expected: 'PREMIUM_PAGE.STARS.TITLE · Telegram Stars' },
    ] as const)('identifies the reserved $plan plan with $provider before continuing', async ({ plan, provider, expected }) => {
        const fixture = await renderOverviewAsync(pendingOrder(plan, provider));
        const view = host(fixture);
        expect(view.querySelector('.tag')?.textContent).toContain(expected);
        expect(view.querySelector('h2')?.textContent).toContain('PREMIUM_PAGE.HERO.UNFINISHED');
        expect(view.querySelector('fd-ui-button:not([hidden]) button')?.textContent).toContain('PREMIUM_PAGE.HERO.CONTINUE');

        fixture.componentRef.setInput('paymentPending', true);
        fixture.detectChanges();
        expect(view.querySelector('.tag')?.textContent).toContain('PREMIUM_PAGE.STATUS.PROCESSING');
        expect(view.querySelector('.tag')?.textContent).not.toContain(expected);
    });

    it.each([
        { plan: null, provider: 'Paddle' },
        { plan: 'yearly', provider: 'TelegramStars' },
        { plan: 'monthly', provider: 'unknown' },
    ] as const)('does not guess an unsupported $plan tariff for $provider', async ({ plan, provider }) => {
        const fixture = await renderOverviewAsync(pendingOrder(plan, provider));
        expect(host(fixture).querySelector('.tag')?.textContent).toContain('PREMIUM_PAGE.STATUS.NONE');
        expect(host(fixture).querySelector('h2')?.textContent).toContain('PREMIUM_PAGE.HERO.UNFINISHED');
    });

    it.each([
        { subscriptionStatus: 'unpaid', isPremium: false, hint: 'PAYMENT_ISSUE_WITHOUT_ACCESS' },
        { subscriptionStatus: 'past_due', isPremium: true, hint: 'PAYMENT_ISSUE_WITH_ACCESS' },
    ])('offers payment repair for $subscriptionStatus with Premium access=$isPremium', async ({ hint, ...state }) => {
        const fixture = await renderOverviewAsync({ ...activeOverview, ...state });
        const manage = vi.fn();
        fixture.componentInstance.manageBilling.subscribe(manage);
        const button = host(fixture).querySelector<HTMLButtonElement>('fd-ui-button:not([hidden]) button');

        expect(button?.textContent).toContain('PREMIUM_PAGE.OVERVIEW.FIX_PAYMENT_ACTION');
        button?.click();
        expect(manage).toHaveBeenCalledOnce();
        expect(host(fixture).textContent).toContain('PREMIUM_PAGE.STATUS.PAYMENT_ISSUE');
        expect(host(fixture).textContent).toContain(`PREMIUM_PAGE.OVERVIEW.${hint}`);
    });

    it('explains how to change access managed outside the portal', async () => {
        const fixture = await renderOverviewAsync({ ...activeOverview, manageBillingAvailable: false, renewalEnabled: false });

        expect(host(fixture).textContent).toContain('PREMIUM_PAGE.OVERVIEW.SUPPORT_MANAGED');
        expect(fixture.componentInstance.viewModel().details).toContainEqual(
            expect.objectContaining({ value: 'PREMIUM_PAGE.OVERVIEW.RENEWAL_NONE' }),
        );
    });

    it('does not expose stale actions while the overview is reloading', async () => {
        const fixture = await renderOverviewAsync(activeOverview);
        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();

        expect(host(fixture).querySelector('button')).toBeNull();
        const placeholderCount = 4;
        expect(host(fixture).querySelectorAll('fd-skeleton')).toHaveLength(placeholderCount);
    });
});

describe('Subscription renewal details', () => {
    it('shows the access end and hides future charge attempts when renewal is canceled', async () => {
        const fixture = await renderOverviewAsync({ ...activeOverview, cancelAtPeriodEnd: true, renewalEnabled: false });
        const text = host(fixture).textContent;

        expect(text).toContain('PREMIUM_PAGE.OVERVIEW.ACCESS_UNTIL');
        expect(text).toContain('Dec 1, 2026');
        expect(text).toContain('PREMIUM_PAGE.BANNERS.CANCEL_AT_PERIOD_END_MESSAGE');
        expect(text).not.toContain('PREMIUM_PAGE.OVERVIEW.RENEWAL_OFF');
        expect(text).not.toContain('PREMIUM_PAGE.OVERVIEW.PERIOD');
        expect(text).not.toContain('PREMIUM_PAGE.OVERVIEW.NEXT_CHARGE');
    });

    it('describes a card-free trial without automatic charges or a support cancellation request', async () => {
        const fixture = await renderOverviewAsync({
            ...activeOverview,
            subscriptionStatus: null,
            premiumTrialActive: true,
            subscriptionProvider: null,
            manageBillingAvailable: false,
            renewalEnabled: false,
        });
        const text = host(fixture).textContent;

        expect(text).toContain('PREMIUM_PAGE.HERO.TRIAL_HINT');
        expect(text).toContain('PREMIUM_PAGE.OVERVIEW.TRIAL_ENDS_ON');
        expect(text).toContain('PREMIUM_PAGE.STATUS.TRIALING');
        expect(text).not.toContain('PREMIUM_PAGE.OVERVIEW.SUPPORT_MANAGED');
        expect(text).not.toContain('Paddle');
    });

    it('keeps paid access active with a quiet renewal-off message after cancellation', async () => {
        const fixture = await renderOverviewAsync({
            ...activeOverview,
            subscriptionStatus: 'canceled',
            cancelAtPeriodEnd: true,
            renewalEnabled: false,
        });
        const badge = host(fixture).querySelector('.tag');

        expect(badge?.textContent).toContain('PREMIUM_PAGE.STATUS.ACCESS_ACTIVE');
        expect(badge?.classList.contains('active')).toBe(true);
        expect(host(fixture).querySelector('.premium-access-page__renewal-note')?.textContent).toContain(
            'PREMIUM_PAGE.BANNERS.CANCEL_AT_PERIOD_END_MESSAGE',
        );
        expect(host(fixture).querySelector('fd-notice-banner')).toBeNull();
    });

    it.each([
        { subscriptionStatus: 'canceled', subscriptionProvider: 'paddle', manageBillingAvailable: true },
        { subscriptionStatus: 'active', subscriptionProvider: 'TelegramStars', manageBillingAvailable: false },
    ])('shows expired access for $subscriptionProvider with billing status $subscriptionStatus', async subscription => {
        const fixture = await renderOverviewAsync({
            ...activeOverview,
            ...subscription,
            isPremium: false,
            cancelAtPeriodEnd: true,
            renewalEnabled: false,
            nextBillingAttemptUtc: null,
        });

        const resumeButton = host(fixture).querySelector<HTMLButtonElement>('fd-ui-button[hidden] button');
        expect(host(fixture).textContent).toContain('PREMIUM_PAGE.OVERVIEW.SUBSCRIPTION_ENDED');
        expect(host(fixture).querySelector('.tag')?.textContent).toContain('PREMIUM_PAGE.STATUS.EXPIRED');
        expect(host(fixture).textContent).not.toContain('PREMIUM_PAGE.OVERVIEW.ACCESS_UNTIL');
        expect(host(fixture).querySelector('.premium-access-page__renewal-note')).toBeNull();
        expect(host(fixture).querySelector('.tag.active')).toBeNull();
        expect(resumeButton).toBeInstanceOf(HTMLButtonElement);
        expect(resumeButton?.textContent).toContain('PREMIUM_PAGE.OVERVIEW.RESUME_ACTION');

        const resume = vi.fn();
        fixture.componentInstance.resumeSubscription.subscribe(resume);
        fixture.componentRef.setInput('plansAvailable', true);
        fixture.detectChanges();
        host(fixture).querySelector<HTMLButtonElement>('fd-ui-button:not([hidden]) button')?.click();
        expect(resume).toHaveBeenCalledOnce();
    });
});

function pendingOrder(plan: BillingOverview['plan'], provider: string): BillingOverview {
    return {
        ...activeOverview,
        isPremium: false,
        accessState: 'free',
        subscriptionStatus: 'pending_checkout',
        checkoutBlockReason: 'checkout_pending',
        manageBillingAvailable: false,
        availableProviders: [provider],
        subscriptionProvider: provider,
        paddleTransactionId: provider.toLowerCase() === 'paddle' ? 'txn_reserved' : null,
        plan,
    };
}

async function renderOverviewAsync(overview: BillingOverview): Promise<ComponentFixture<PremiumOverviewCardComponent>> {
    await TestBed.configureTestingModule({
        imports: [PremiumOverviewCardComponent],
        providers: [provideTranslateTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(PremiumOverviewCardComponent);
    const viewModel = buildPremiumOverviewCardViewModel(overview, overview.isPremium, true, {
        periodEnd: 'Dec 1, 2026',
        periodStart: 'Nov 1, 2026',
        nextBillingAttempt: 'Dec 1, 2026',
    });
    for (const [name, value] of Object.entries({ overview, viewModel, portalLoading: false, trialLoading: false, isLoading: false })) {
        fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
    return fixture;
}

function host(fixture: ComponentFixture<PremiumOverviewCardComponent>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
}

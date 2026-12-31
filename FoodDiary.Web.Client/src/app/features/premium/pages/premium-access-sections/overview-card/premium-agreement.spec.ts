import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { type Observable, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../../services/auth.service';
import type { BillingOverview } from '../../../../../shared/models/billing.models';
import { PremiumBillingFacade } from '../../../lib/premium-billing.facade';
import { buildPremiumOverviewCardViewModel } from '../../premium-access/premium-access-lib/premium-access-view.mapper';
import { PremiumDetailsCardComponent } from '../details-card/premium-details-card';
import { PremiumOverviewCardComponent } from './premium-overview-card';

const trial: BillingOverview = {
    isPremium: true,
    accessState: 'trial',
    checkoutBlockReason: 'active',
    subscriptionStatus: 'trialing',
    plan: 'monthly',
    subscriptionProvider: 'Paddle',
    currentPeriodStartUtc: '2026-12-01T00:00:00Z',
    currentPeriodEndUtc: '2026-12-08T00:00:00Z',
    nextBillingAttemptUtc: '2026-12-08T00:00:00Z',
    cancelAtPeriodEnd: false,
    renewalEnabled: true,
    manageBillingAvailable: true,
    cancellationAvailable: true,
    agreementVersion: 'version',
    premiumTrialStartUtc: null,
    premiumTrialEndUtc: null,
    premiumTrialActive: false,
    premiumTrialUsed: false,
    canStartPremiumTrial: false,
    provider: 'Paddle',
    paddleClientToken: null,
    availableProviders: ['Paddle'],
};

const dates = { periodStart: 'Dec 1', periodEnd: 'Dec 8', nextBillingAttempt: 'Dec 8' };

beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideTranslateTesting(), provideRouter([])] });
});

function renderDetails(account: BillingOverview): HTMLElement {
    const fixture = TestBed.createComponent(PremiumDetailsCardComponent);
    fixture.componentRef.setInput('account', account);
    fixture.componentRef.setInput('vm', buildPremiumOverviewCardViewModel(account, account.isPremium, false, dates));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
}

describe('Premium billing details', () => {
    it.each([
        { accessState: 'manual', reason: 'MANUAL' },
        { accessState: 'free', reason: 'UNAVAILABLE' },
    ] as const)('explains $accessState access without presenting a recurring charge', ({ accessState, reason }) => {
        const view = renderDetails({
            ...trial,
            isPremium: accessState === 'manual',
            accessState,
            subscriptionProvider: null,
            subscriptionStatus: null,
            checkoutBlockReason: null,
            plan: null,
            renewalEnabled: false,
            manageBillingAvailable: false,
            cancellationAvailable: false,
            nextBillingAttemptUtc: null,
        });
        expect(view.querySelector('.explanation p')?.textContent).toContain(`PREMIUM_PAGE.DETAILS.${reason}`);
        expect(view.textContent).not.toContain('PREMIUM_PAGE.OVERVIEW.NEXT_CHARGE');
    });

    it('shows the provider, plan, renewal and charge date during an auto-renewing trial', () => {
        const text = renderDetails(trial).textContent;
        expect(text).toContain('Paddle');
        expect(text).toContain('PREMIUM_PAGE.PLANS.MONTHLY.TITLE');
        expect(text).toContain('PREMIUM_PAGE.OVERVIEW.RENEWAL_ON');
        expect(text).toContain('PREMIUM_PAGE.OVERVIEW.NEXT_CHARGE');
        expect(text).toContain('Dec 8');
        expect(text).not.toContain('PREMIUM_PAGE.DETAILS.UNAVAILABLE');
        expect(text).not.toContain('PREMIUM_PAGE.OVERVIEW.RENEWAL_TRIAL');
    });

    it('hides the next charge for a canceled trial even if its previous date is still present', () => {
        const text = renderDetails({ ...trial, cancelAtPeriodEnd: true, renewalEnabled: false }).textContent;
        expect(text).toContain('Paddle');
        expect(text).not.toContain('PREMIUM_PAGE.OVERVIEW.NEXT_CHARGE');
    });

    it('links directly to Telegram and returns to Premium after linking', () => {
        const view = renderDetails({
            ...trial,
            isPremium: false,
            subscriptionProvider: null,
            subscriptionStatus: null,
            accessState: 'free',
            checkoutBlockReason: 'telegram_required',
            availableProviders: [],
            manageBillingAvailable: false,
            cancellationAvailable: false,
            renewalEnabled: false,
        });
        const link = view.querySelector('a');
        expect(link).toBeInstanceOf(HTMLAnchorElement);
        expect(link?.pathname).toBe('/auth/telegram');
        expect(new URLSearchParams(link?.search).get('returnUrl')).toBe('/premium');
        expect(link?.textContent).toContain('PREMIUM_PAGE.DETAILS.LINK_TELEGRAM');
    });
});

describe('Telegram Stars renewal', () => {
    it.each(['active', 'past_due'])('allows disabling future renewals while %s with an unconfirmed charge', async subscriptionStatus => {
        const account: BillingOverview = {
            ...trial,
            subscriptionStatus,
            subscriptionProvider: 'TelegramStars',
            provider: 'TelegramStars',
            availableProviders: ['TelegramStars'],
            isPremium: false,
            manageBillingAvailable: false,
            accessState: 'expired',
            checkoutBlockReason: 'renewal_pending',
        };
        const result = { ...account, cancellationAvailable: false, cancelAtPeriodEnd: true, renewalEnabled: false };
        const cancelSubscription = vi.fn(() => of({ overview: result }));
        const open = vi
            .fn<(component: unknown, config: { data: { messageKey: string } }) => unknown>()
            .mockReturnValueOnce({ afterClosed: () => of(true) })
            .mockReturnValueOnce({ afterClosed: () => of({ comment: null, reasonCode: null }) });
        TestBed.configureTestingModule({
            providers: [
                { provide: FdUiDialogService, useValue: { open } },
                { provide: FdUiToastService, useValue: { success: vi.fn() } },
                {
                    provide: AuthService,
                    useValue: { getUserId: (): string => 'owner', refreshSession: (): Observable<boolean> => of(true) },
                },
                { provide: PremiumBillingFacade, useValue: { cancelSubscription } },
            ],
        });
        const fixture = TestBed.createComponent(PremiumOverviewCardComponent);
        fixture.componentRef.setInput('overview', account);
        fixture.componentRef.setInput('viewModel', buildPremiumOverviewCardViewModel(account, false, false, dates));
        fixture.componentRef.setInput('paymentPending', true);
        const changed = vi.fn();
        fixture.componentInstance.overviewChanged.subscribe(changed);
        fixture.detectChanges();
        const view = fixture.nativeElement as HTMLElement;
        expect(view.querySelector('.tag')?.textContent).toContain('PREMIUM_PAGE.STATUS.PROCESSING');
        expect(view.querySelector('h2')?.textContent).toContain('PREMIUM_PAGE.HERO.RENEWING');
        const visible = [...view.querySelectorAll('fd-ui-button:not([hidden]) button')];
        expect(visible.map(button => button.textContent.trim())).toEqual([
            'PREMIUM_PAGE.HERO.CHECK',
            'PREMIUM_PAGE.OVERVIEW.MANAGE_ACTION',
        ]);
        const manage = view.querySelector('fd-premium-cancellation-actions button');
        if (!(manage instanceof HTMLButtonElement)) {
            throw new Error('Missing subscription management action');
        }
        manage.click();
        await vi.waitFor(() => {
            expect(changed).toHaveBeenCalledExactlyOnceWith(result);
        });
        const notice = 'PREMIUM_PAGE.CANCELLATION.RENEWAL_PENDING';
        expect(open.mock.calls.map(([, config]) => config.data.messageKey)).toEqual([notice, notice]);
        expect(cancelSubscription).toHaveBeenCalledExactlyOnceWith(account.agreementVersion);
    });
});

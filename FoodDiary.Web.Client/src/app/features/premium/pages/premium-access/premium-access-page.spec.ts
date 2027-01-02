import { DOCUMENT } from '@angular/common';
import { ApplicationRef, PLATFORM_ID, signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { NEVER, type Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../../../environments/environment';
import { waitForAsyncTasksAsync } from '../../../../../testing/async-testing';
import { AuthService } from '../../../../services/auth.service';
import { TelegramWebAppService } from '../../../../shared/auth/telegram-web-app.service';
import type {
    BillingOverview,
    BillingPlan,
    BillingProvider,
    CheckoutSessionResponse,
    PortalSessionResponse,
} from '../../../../shared/models/billing.models';
import { BrowserStorageService } from '../../../../shared/platform/browser-storage.service';
import { WeeklyAnalysisInvitationService } from '../../../../shared/privacy/weekly-analysis-invitation.service';
import { PaddleCheckoutService } from '../../lib/paddle-checkout.service';
import { PremiumBillingFacade } from '../../lib/premium-billing.facade';
import { PremiumPlanPricingFacade } from '../../lib/premium-plan-pricing.facade';
import { PremiumAccessPageComponent } from './premium-access-page';

const CHECKOUT_URL = 'https://checkout.example/session';
const PORTAL_URL = 'https://portal.example/session';
const ASYNC_SETTLE_TURNS = 8;
const CHECKOUT_POLL_DELAY_MS = 1500;
const CHECKOUT_RETRY_READS = 3;
const CHECKOUT_POLL_ATTEMPTS = 6;
const DELAYED_ACTIVATION_OVERVIEW_READS = 2;
const DEFAULT_PADDLE_CLIENT_TOKEN = environment.paddleClientToken;

type BillingServiceMock = {
    getOverview: ReturnType<typeof vi.fn<() => Observable<BillingOverview>>>;
    startPremiumTrial: ReturnType<typeof vi.fn<() => Observable<BillingOverview>>>;
    createCheckoutSession: ReturnType<typeof vi.fn<(plan: BillingPlan, provider?: BillingProvider) => Observable<CheckoutSessionResponse>>>;
    createPortalSession: ReturnType<typeof vi.fn<() => Observable<PortalSessionResponse>>>;
};

type AuthServiceMock = {
    isPremium: WritableSignal<boolean>;
    refreshSession: ReturnType<typeof vi.fn<() => Observable<boolean>>>;
};

type ToastServiceMock = {
    success: ReturnType<typeof vi.fn<(message: string) => void>>;
    info: ReturnType<typeof vi.fn<(message: string) => void>>;
    error: ReturnType<typeof vi.fn<(message: string, options?: { action?: string }) => { onAction: () => Observable<void> }>>;
};

type RouterMock = {
    navigate: ReturnType<typeof vi.fn<(commands: unknown[], extras: Record<string, unknown>) => Promise<boolean>>>;
};

type FakeDocument = Pick<Document, 'getElementById'> & { visibilityState: DocumentVisibilityState } & {
    location: {
        href: string;
    };
};

let billingService: BillingServiceMock;
let authService: AuthServiceMock;
let toastService: ToastServiceMock;
let retryAction: Subject<void>;
let router: RouterMock;
let routeStub: { snapshot: { queryParamMap: ReturnType<typeof convertToParamMap> } };
let fakeDocument: FakeDocument;
let queryParams: Record<string, string>;
let paddlePreview: ReturnType<typeof vi.fn<PaddleCheckoutService['previewPlanPricesAsync']>>;
let paddleOpen: ReturnType<typeof vi.fn<PaddleCheckoutService['openTransactionCheckoutAsync']>>;
let currentLanguage: string;
const openTrialDialog = vi.fn();
let miniApp: boolean;
let openInvoice: ReturnType<typeof vi.fn<(url: string) => Promise<string>>>;

describe('Premium Telegram Stars', () => {
    beforeEach(resetMocks);

    function offerStars(): void {
        billingService.getOverview.mockReturnValue(
            of({ ...createOverview(), availableProviders: ['paddle', 'TelegramStars'], telegramStarsPrice: 500 }),
        );
        billingService.createCheckoutSession.mockReturnValue(of({ sessionId: 'stars-owned', url: 'https://t.me/$owned', plan: 'monthly' }));
    }

    it('keeps website Paddle and opens the Stars invoice for a linked account', async () => {
        offerStars();
        const { component } = setupComponent();
        await settleAsync();
        expect(component['availableProviders']()).toEqual(['paddle', 'TelegramStars']);
        await component['startCheckoutAsync']('monthly', 'TelegramStars');
        expect(billingService.createCheckoutSession).toHaveBeenCalledWith('monthly', 'TelegramStars');
        expect(fakeDocument.location.href).toBe('https://t.me/$owned');
        expect(checkoutOwner).toBe('owner');
        expect(openInvoice).not.toHaveBeenCalled();
    });

    it('offers only the 30-day Stars plan in Telegram and never loads Paddle pricing', async () => {
        miniApp = true;
        offerStars();
        const { component } = setupComponent();
        await settleAsync();
        expect(component['availableProviders']()).toEqual(['TelegramStars']);
        expect(component['planCards']().map(card => card.plan)).toEqual(['monthly']);
        expect(paddlePreview).not.toHaveBeenCalled();
        expect(component['pricing'].unavailable()).toBe(false);
        await component['startCheckoutAsync']('monthly', 'paddle');
        expect(billingService.createCheckoutSession).not.toHaveBeenCalled();
    });

    it.each(['paid', 'pending'])('invites a %s Stars checkout only after the API confirms paid access', async state => {
        miniApp = true;
        offerStars();
        const { component } = setupComponent();
        await settleAsync();
        billingService.getOverview.mockReturnValue(of({ ...paidOverview(), availableProviders: ['TelegramStars'] }));
        authService.refreshSession.mockImplementation(refreshPremium);
        openInvoice.mockResolvedValue(state);
        await component['startCheckoutAsync']('monthly', 'TelegramStars');
        expect(openInvoice).toHaveBeenCalledWith('https://t.me/$owned');
        expect(authService.refreshSession).toHaveBeenCalledOnce();
        expect(component['checkoutReturnState']()).toBe('success');
        expect(component['isPremium']()).toBe(true);
        expect(afterPremium).toHaveBeenCalledExactlyOnceWith('owner');
    });

    it('does not activate or refresh Premium when the Telegram invoice is canceled', async () => {
        miniApp = true;
        offerStars();
        openInvoice.mockResolvedValue('cancelled');
        const { component } = setupComponent();
        await settleAsync();
        await component['startCheckoutAsync']('monthly', 'TelegramStars');
        expect(component['isPremium']()).toBe(false);
        expect(component['checkoutReturnState']()).toBe('canceled');
        expect(authService.refreshSession).not.toHaveBeenCalled();
        expect(afterPremium).not.toHaveBeenCalled();
    });

    it('keeps the free plan and reports a failed Telegram invoice', async () => {
        miniApp = true;
        offerStars();
        openInvoice.mockResolvedValue('failed');
        const { component } = setupComponent();
        await settleAsync();
        await component['startCheckoutAsync']('monthly', 'TelegramStars');
        expect(component['isPremium']()).toBe(false);
        expect(component['checkoutReturnState']()).toBeNull();
        expect(component['errorMessage']()).toBe('PREMIUM_PAGE.ERROR_CHECKOUT');
        expect(authService.refreshSession).not.toHaveBeenCalled();
        expect(afterPremium).not.toHaveBeenCalled();
    });
});

describe('Checkout session identity', () => {
    beforeEach(resetMocks);

    it('reloads the overview without redirecting when the provider returns another plan', async () => {
        billingService.createCheckoutSession.mockReturnValueOnce(of({ sessionId: 'other', url: CHECKOUT_URL, plan: 'yearly' }));
        const { component } = setupComponent();
        await settleAsync();
        await component['startCheckoutAsync']('monthly', 'paddle');
        expect(billingService.getOverview).toHaveBeenCalledTimes(2);
        expect(fakeDocument.location.href).toBe('');
        expect(checkoutOwner).toBeNull();
        expect(component['checkoutBlocked']()).toBe(false);
    });

    it('does not submit a yearly plan when only Stars is available', async () => {
        billingService.getOverview.mockReturnValue(of({ ...createOverview(), availableProviders: ['TelegramStars'] }));
        const { component } = setupComponent();
        await settleAsync();
        await component['startCheckoutAsync']('yearly');
        expectCheckoutErrorToast();
        expect(billingService.createCheckoutSession).not.toHaveBeenCalled();
    });

    it('keeps the provider of a reserved Stars order and opens just one session without reactivating Premium', async () => {
        const reserved = {
            ...pendingOrder('monthly', 'TelegramStars'),
            isPremium: true,
            accessState: 'manual',
            availableProviders: ['paddle', 'TelegramStars'],
        };
        authService.isPremium.set(true);
        billingService.getOverview.mockReturnValue(of(reserved));
        const { component } = setupComponent();
        await settleAsync();
        await component['resumeCheckoutAsync']();
        expect(billingService.createCheckoutSession).toHaveBeenCalledExactlyOnceWith('monthly', 'TelegramStars');
        expect(fakeDocument.location.href).toBe(CHECKOUT_URL);
        expect(checkoutOwner).toBeNull();
    });

    it('does not associate a resumed Paddle checkout with an activation for an existing subscriber', async () => {
        const reserved = { ...pendingOrder('monthly', 'paddle'), isPremium: true, accessState: 'manual' };
        billingService.getOverview.mockReturnValue(of(reserved));
        authService.isPremium.set(true);
        const { component } = setupComponent();
        await settleAsync();
        await component['resumeCheckoutAsync']();
        expect(paddleOpen.mock.calls.map(([id]) => id)).toEqual(['txn_saved']);
        expect(checkoutOwner).toBeNull();
    });

    it('keeps the Mini App in Telegram when a Paddle transaction is supplied in the URL', async () => {
        miniApp = true;
        queryParams = { _ptxn: 'txn_foreign' };
        billingService.getOverview.mockReturnValue(of({ ...createOverview(), paddleClientToken: 'test_token' }));
        setupComponent();
        await settleAsync();
        expect(paddleOpen).not.toHaveBeenCalled();
        expectCheckoutErrorToast();
        expect(router.navigate).not.toHaveBeenCalled();
    });
});

describe('Premium status recovery', () => {
    beforeEach(resetMocks);

    it('retries a failed manual payment check without issuing checkout or concurrent reads', async () => {
        billingService.getOverview.mockReturnValueOnce(of(pendingOrder('monthly', 'paddle')));
        const { component } = setupComponent();
        await settleAsync();
        billingService.getOverview.mockReturnValueOnce(throwError(() => new Error('Offline')));
        await component['checkPaymentAsync']();
        expect(component['errorMessage']()).toBe('PREMIUM_PAGE.ERROR_GENERIC');
        const status = new Subject<BillingOverview>();
        billingService.getOverview.mockReturnValueOnce(status);
        retryAction.next();
        expect(component['checkingPayment']()).toBe(true);
        await component['checkPaymentAsync']();
        await component['retryAfterErrorAsync']();
        expect(billingService.getOverview).toHaveBeenCalledTimes(CHECKOUT_RETRY_READS);
        status.next(createOverview());
        await settleAsync();
        expect(component['checkingPayment']()).toBe(false);
        expect(component['showPlans']()).toBe(true);
        expect(billingService.createCheckoutSession).not.toHaveBeenCalled();
    });

    it('does not replay checkout once a new overview blocks it', async () => {
        billingService.createCheckoutSession.mockReturnValueOnce(throwError(() => new Error('Offline')));
        const { component } = setupComponent();
        await settleAsync();
        await component['startCheckoutAsync']('monthly');
        billingService.getOverview.mockReturnValue(of({ ...createOverview(), checkoutBlockReason: 'telegram_required' }));
        retryAction.next();
        await settleAsync();
        expect(component['supportProvider']()).toBe('telegramstars');
        expect(component['showPlans']()).toBe(false);
        expect(billingService.createCheckoutSession).toHaveBeenCalledOnce();
    });

    it('reports the failed status read instead of claiming that a Stars reservation was cancelled', async () => {
        miniApp = true;
        billingService.getOverview.mockReturnValueOnce(of({ ...createOverview(), availableProviders: ['TelegramStars'] }));
        const { component } = setupComponent();
        await settleAsync();
        billingService.getOverview.mockReturnValueOnce(throwError(() => new Error('Offline')));
        await component['startCheckoutAsync']('monthly', 'TelegramStars');
        expect(openInvoice).toHaveBeenCalledOnce();
        expect(component['checkoutReturnState']()).toBeNull();
        expect(component['errorMessage']()).toBe('PREMIUM_PAGE.ERROR_GENERIC');
        expect(toastService.info).not.toHaveBeenCalled();
    });

    it('ignores an activation refresh superseded by a more recent billing event', async () => {
        queryParams = { checkout: 'success' };
        const refresh = new Subject<boolean>();
        authService.refreshSession.mockReturnValueOnce(refresh);
        billingService.getOverview.mockReturnValueOnce(throwError(() => new Error('Offline')));
        const { component } = setupComponent();
        await settleAsync();
        expect(refresh.observed).toBe(true);
        const update = paidOverview();
        component['applyBillingChange'](update);
        refresh.next(true);
        await settleAsync();
        expect(component['overview']()).toBe(update);
        expect(billingService.getOverview).toHaveBeenCalledOnce();
    });
});

describe('PremiumAccessPageComponent checkout', () => {
    beforeEach(resetMocks);

    it('redirects to checkout session URL for selected provider', async () => {
        const { component } = setupComponent();
        await settleAsync();

        await component['startCheckoutAsync']('monthly', 'paddle');

        expect(billingService.createCheckoutSession).toHaveBeenCalledWith('monthly', 'paddle');
        expect(fakeDocument.location.href).toBe(CHECKOUT_URL);
        expect(component['checkoutLoadingPlan']()).toBeNull();
    });

    it('shows checkout error when session URL is empty', async () => {
        billingService.createCheckoutSession.mockReturnValue(of({ sessionId: 'session-1', url: '', plan: 'monthly' }));
        const { component } = setupComponent();
        await settleAsync();

        await component['startCheckoutAsync']('monthly');

        expect(fakeDocument.location.href).toBe('');
        expect(component['errorMessage']()).toBe('PREMIUM_PAGE.ERROR_CHECKOUT');
        expectCheckoutErrorToast();
    });

    it('does not create a second checkout session while checkout is loading', async () => {
        billingService.createCheckoutSession.mockReturnValue(NEVER);
        const { component } = setupComponent();
        await settleAsync();

        void component['startCheckoutAsync']('monthly', 'paddle');
        await settleAsync();
        await component['startCheckoutAsync']('yearly', 'paddle');

        expect(billingService.createCheckoutSession).toHaveBeenCalledTimes(1);
        expect(billingService.createCheckoutSession).toHaveBeenCalledWith('monthly', 'paddle');
        expect(component['checkoutLoadingPlan']()).toBe('monthly');
    });
});

describe('PremiumAccessPageComponent entitlement recovery', () => {
    beforeEach(resetMocks);

    it('refreshes stale free claims for active access and avoids another refresh once they match', async () => {
        billingService.getOverview.mockReturnValue(of({ ...createOverview(), isPremium: true, premiumTrialActive: true }));
        authService.refreshSession.mockImplementation(() => {
            authService.isPremium.set(true);
            return of(true);
        });
        const { component } = setupComponent();
        await settleAsync();
        expect(authService.refreshSession).toHaveBeenCalledTimes(1);
        expect(authService.isPremium()).toBe(true);
        await component['retryAfterErrorAsync']();
        expect(authService.refreshSession).toHaveBeenCalledTimes(1);
        expect(component['errorMessage']()).toBeNull();
    });

    it('refreshes stale Premium claims when the trusted overview no longer grants access', async () => {
        authService.isPremium.set(true);
        authService.refreshSession.mockImplementation(() => {
            authService.isPremium.set(false);
            return of(true);
        });
        setupComponent();
        await settleAsync();
        expect(authService.refreshSession).toHaveBeenCalledTimes(1);
        expect(authService.isPremium()).toBe(false);
    });

    it('keeps matching free access and SSR overview reads free of session refresh side effects', async () => {
        setupComponent();
        await settleAsync();
        expect(authService.refreshSession).not.toHaveBeenCalled();
        TestBed.resetTestingModule();
        billingService.getOverview.mockReturnValue(of({ ...createOverview(), isPremium: true }));
        setupComponent('server');
        await settleAsync();
        expect(authService.refreshSession).not.toHaveBeenCalled();
    });

    it('explains failed access refresh and recovers through the existing overview retry', async () => {
        billingService.getOverview.mockReturnValue(of({ ...createOverview(), isPremium: true }));
        authService.refreshSession.mockReturnValue(of(false));
        const { component } = setupComponent();
        await settleAsync();
        expect(component['errorMessage']()).toBe('PREMIUM_PAGE.ERROR_ACCESS_REFRESH');
        expect(authService.isPremium()).toBe(false);
        authService.refreshSession.mockImplementation(() => {
            authService.isPremium.set(true);
            return of(true);
        });
        await component['retryAfterErrorAsync']();
        expect(component['errorMessage']()).toBeNull();
        expect(authService.isPremium()).toBe(true);
    });

    it('keeps the started trial but does not announce successful access when refresh fails', async () => {
        const { component } = setupComponent();
        await settleAsync();
        billingService.startPremiumTrial.mockReturnValue(of({ ...createOverview(), isPremium: true, premiumTrialActive: true }));
        authService.refreshSession.mockReturnValue(of(false));
        await component['startTrialAsync']();
        expect(component['overview']()?.premiumTrialActive).toBe(true);
        expect(component['errorMessage']()).toBe('PREMIUM_PAGE.ERROR_ACCESS_REFRESH');
        expect(toastService.success).not.toHaveBeenCalled();
        expect(component['trialLoading']()).toBe(false);
    });
});

describe('PremiumAccessPageComponent historical subscription', () => {
    beforeEach(resetMocks);

    it.each(['canceled', null])('offers existing plans when a historical portal remains available with status %s', async status => {
        billingService.getOverview.mockReturnValue(
            of({ ...createOverview(), subscriptionStatus: status, manageBillingAvailable: true, canStartPremiumTrial: false }),
        );
        const { component } = setupComponent();
        await settleAsync();

        expect(component['showPlans'](), 'An ended subscription must allow choosing a new plan').toBe(true);
        expect(component['overviewViewModel']().showManageBilling).toBe(true);
        expect(billingService.createCheckoutSession).not.toHaveBeenCalled();
        await component['startCheckoutAsync']('monthly', 'paddle');
        expect(billingService.createCheckoutSession).toHaveBeenCalledWith('monthly', 'paddle');
        expect(fakeDocument.location.href).toBe(CHECKOUT_URL);
    });

    it.each(['active', 'past_due', 'paused', 'unpaid', 'incomplete'])(
        'keeps an unresolved subscription with status %s in management without a new checkout',
        async status => {
            billingService.getOverview.mockReturnValue(
                of({ ...createOverview(), subscriptionStatus: status, manageBillingAvailable: true }),
            );
            const { component } = setupComponent();
            await settleAsync();

            expect(component['showPlans']()).toBe(false);
            expect(component['overviewViewModel']().showManageBilling).toBe(true);
            expect(billingService.createCheckoutSession).not.toHaveBeenCalled();
        },
    );
});

describe('PremiumAccessPageComponent prices', () => {
    beforeEach(resetMocks);

    it('keeps an unpaid subscription manageable without offering a duplicate checkout', async () => {
        billingService.getOverview.mockReturnValue(
            of({ ...createOverview(), isPremium: false, subscriptionStatus: 'unpaid', manageBillingAvailable: true }),
        );
        const { component } = setupComponent();
        await settleAsync();

        expect(component['overviewViewModel']().showManageBilling).toBe(true);
        expect(component['showPlans']()).toBe(false);
        expect(billingService.createCheckoutSession).not.toHaveBeenCalled();
        await component['openPortalAsync']();
        expect(fakeDocument.location.href).toBe(PORTAL_URL);
    });

    it('loads visible plan prices from public catalog configuration without creating checkout', async () => {
        billingService.getOverview.mockReturnValue(
            of({
                ...createOverview(),
                paddleClientToken: 'test_token',
                paddleMonthlyPriceId: 'pri_month',
                paddleYearlyPriceId: 'pri_year',
            }),
        );
        const { component } = setupComponent();
        await settleAsync();
        TestBed.tick();
        await TestBed.inject(ApplicationRef).whenStable();

        expect(paddlePreview).toHaveBeenCalledWith(
            { monthly: 'pri_month', yearly: 'pri_year' },
            { token: 'test_token', environment: 'sandbox', locale: 'en' },
        );
        expect(component['pricing'].prices().monthly?.formattedTotal).toBe('$8.00');
        expect(billingService.createCheckoutSession).not.toHaveBeenCalled();
        expect(paddleOpen).not.toHaveBeenCalled();
    });

    it('does not request catalog prices when plans are hidden for paid Premium', async () => {
        billingService.getOverview.mockReturnValue(
            of({
                ...createOverview(),
                isPremium: true,
                paddleClientToken: 'test_token',
                paddleMonthlyPriceId: 'pri_month',
                paddleYearlyPriceId: 'pri_year',
            }),
        );
        setupComponent();
        await settleAsync();
        expect(paddlePreview).not.toHaveBeenCalled();
    });
});

describe('Premium payment recovery with current checkout policy', () => {
    beforeEach(resetMocks);

    it.each(['unpaid', 'past_due'])('offers payment repair instead of a duplicate checkout for a manageable %s agreement', async status => {
        billingService.getOverview.mockReturnValue(
            of({
                ...createOverview(),
                accessState: 'expired',
                checkoutBlockReason: null,
                subscriptionStatus: status,
                subscriptionProvider: 'paddle',
                canStartPremiumTrial: false,
                manageBillingAvailable: true,
            }),
        );
        const { component } = setupComponent();
        await settleAsync();
        expect(component['showPlans']()).toBe(false);
        expect(component['overviewViewModel']().showManageBilling).toBe(true);
        await component['startCheckoutAsync']('monthly', 'paddle');
        expect(billingService.createCheckoutSession).not.toHaveBeenCalled();
        await component['openPortalAsync']();
        expect(fakeDocument.location.href).toBe(PORTAL_URL);
    });

    it.each(['unpaid', 'past_due'])(
        'can resubscribe after %s when the server permits checkout and no portal is available',
        async status => {
            billingService.getOverview.mockReturnValue(
                of({
                    ...createOverview(),
                    accessState: 'expired',
                    checkoutBlockReason: null,
                    subscriptionStatus: status,
                    canStartPremiumTrial: false,
                    manageBillingAvailable: false,
                }),
            );
            const { component } = setupComponent();
            await settleAsync();
            expect(component['showPlans']()).toBe(true);
            await component['startCheckoutAsync']('monthly', 'paddle');
            expect(billingService.createCheckoutSession).toHaveBeenCalledExactlyOnceWith('monthly', 'paddle');
        },
    );
});

describe('PremiumAccessPageComponent overview and portal', () => {
    beforeEach(resetMocks);

    it('opens billing portal session', async () => {
        const { component } = setupComponent();
        await settleAsync();

        await component['openPortalAsync']();

        expect(billingService.createPortalSession).toHaveBeenCalled();
        expect(fakeDocument.location.href).toBe(PORTAL_URL);
        expect(component['portalLoading']()).toBe(false);
    });

    it('does not create a second portal session while portal is loading', async () => {
        billingService.createPortalSession.mockReturnValue(NEVER);
        const { component } = setupComponent();
        await settleAsync();

        void component['openPortalAsync']();
        await settleAsync();
        await component['openPortalAsync']();

        expect(billingService.createPortalSession).toHaveBeenCalledTimes(1);
        expect(component['portalLoading']()).toBe(true);
    });

    it('stores overview load errors when no overview is loaded', async () => {
        billingService.getOverview.mockReturnValue(throwError(() => new Error('Network down')));
        const { component } = setupComponent();
        await settleAsync();

        expect(component['overview']()).toBeNull();
        expect(component['errorMessage']()).toBe('PREMIUM_PAGE.ERROR_GENERIC');
        expect(component['isLoading']()).toBe(false);
    });

    it('starts premium trial and refreshes token', async () => {
        const trialDays = 7;
        const start = new Date();
        const delaySeconds = 5;
        start.setSeconds(start.getSeconds() + delaySeconds);
        const end = new Date(start);
        end.setUTCDate(end.getUTCDate() + trialDays);
        const trialOverview = {
            ...createOverview(),
            premiumTrialStartUtc: start.toISOString(),
            premiumTrialEndUtc: end.toISOString(),
            isPremium: true,
            subscriptionStatus: 'trialing',
            premiumTrialActive: true,
            premiumTrialUsed: true,
            canStartPremiumTrial: false,
        };
        billingService.startPremiumTrial.mockReturnValue(of(trialOverview));
        const { component } = setupComponent();
        await settleAsync();

        await component['startTrialAsync']();

        expect(billingService.startPremiumTrial).toHaveBeenCalled();
        expect(authService.refreshSession).toHaveBeenCalled();
        expect(component['overview']()).toEqual(trialOverview);
        expect(component['overviewViewModel']().trialDaysLeft).toBe(trialDays);
        expect(component['trialLoading']()).toBe(false);
        expect(toastService.success).toHaveBeenCalledWith('PREMIUM_PAGE.BANNERS.TRIAL_STARTED_MESSAGE');
        expect(afterTrial).toHaveBeenCalledExactlyOnceWith('owner');
    });

    it('does not start a second premium trial while trial request is loading', async () => {
        billingService.startPremiumTrial.mockReturnValue(NEVER);
        const { component } = setupComponent();
        await settleAsync();

        void component['startTrialAsync']();
        await settleAsync();
        await component['startTrialAsync']();

        expect(billingService.startPremiumTrial).toHaveBeenCalledTimes(1);
        expect(component['trialLoading']()).toBe(true);
    });
});

describe('Premium trial confirmation and rejected actions', () => {
    beforeEach(resetMocks);

    it.each(['dismiss', 'switch', 'leave'])('abandons the trial confirmation on %s', async action => {
        const { component } = setupComponent();
        await settleAsync();
        const result = new Subject<boolean>();
        const close = vi.fn();
        openTrialDialog.mockReturnValue({ afterClosed: (): Observable<boolean> => result, close });
        component['requestTrial']();
        expect(openTrialDialog).toHaveBeenCalledOnce();
        if (action === 'leave') {
            TestBed.resetTestingModule();
            expect(close).toHaveBeenCalledOnce();
        } else if (action === 'switch') {
            currentAccount.set('replacement');
        }
        result.next(action !== 'dismiss');
        expect(billingService.startPremiumTrial).not.toHaveBeenCalled();
        expect(afterTrial).not.toHaveBeenCalled();
    });

    it('keeps confirmation closed while access is being checked', async () => {
        const { component } = setupComponent();
        await settleAsync();
        const checking = component['checkPaymentAsync']();
        component['requestTrial']();
        await checking;
        expect(openTrialDialog).not.toHaveBeenCalled();
        expect(billingService.startPremiumTrial).not.toHaveBeenCalled();
    });

    it('recognizes active access on a rejected trial without reporting unavailable access', async () => {
        const { component } = setupComponent();
        await settleAsync();
        billingService.startPremiumTrial.mockReturnValueOnce(throwError(() => ({ error: { error: 'Billing.SubscriptionAlreadyActive' } })));
        billingService.getOverview.mockReturnValue(of(paidOverview()));
        await component['startTrialAsync']();
        expect(component['isPremium']()).toBe(true);
        expect(toastService.info).not.toHaveBeenCalled();
    });

    it.each(['trial', 'checkout'])('refreshes access without repeating a %s rejected for missing email', async action => {
        const { component } = setupComponent();
        await settleAsync();
        const failure = throwError(() => ({ error: { error: 'User.EmailRequired' } }));
        if (action === 'trial') {
            billingService.startPremiumTrial.mockReturnValueOnce(failure);
            component['requestTrial']();
        } else {
            billingService.createCheckoutSession.mockReturnValueOnce(failure);
            await component['startCheckoutAsync']('monthly');
        }
        await settleAsync();
        expect(component['errorMessage']()).toBe('PREMIUM_PAGE.ERROR_EMAIL_REQUIRED');
        retryAction.next();
        await settleAsync();
        expect(billingService.getOverview).toHaveBeenCalledTimes(2);
        expect(billingService.startPremiumTrial).toHaveBeenCalledTimes(action === 'trial' ? 1 : 0);
        expect(billingService.createCheckoutSession).toHaveBeenCalledTimes(action === 'checkout' ? 1 : 0);
    });
});

describe('Premium recovery actions', () => {
    beforeEach(resetMocks);

    it('retries the failed portal request from the toast without replacing it with an unrelated overview load', async () => {
        billingService.createPortalSession.mockReturnValueOnce(throwError(() => new Error('timeout')));
        const { component } = setupComponent();
        await settleAsync();
        await component['openPortalAsync']();

        retryAction.next();
        await settleAsync();
        expect(billingService.createPortalSession).toHaveBeenCalledTimes(2);
        expect(billingService.getOverview).toHaveBeenCalledOnce();
        expect(fakeDocument.location.href).toBe(PORTAL_URL);
    });

    it('retries the failed trial request and never starts a second trial after success', async () => {
        billingService.startPremiumTrial
            .mockReturnValueOnce(throwError(() => new Error('timeout')))
            .mockReturnValueOnce(of({ ...createOverview(), isPremium: true, premiumTrialActive: true, canStartPremiumTrial: false }));
        const { component } = setupComponent();
        await settleAsync();
        await component['startTrialAsync']();
        retryAction.next();
        await settleAsync();
        await component['startTrialAsync']();
        expect(billingService.startPremiumTrial).toHaveBeenCalledTimes(2);
        expect(afterTrial).toHaveBeenCalledOnce();
    });

    it('reloads eligibility before retrying the exact selected provider and plan', async () => {
        billingService.createCheckoutSession.mockReturnValueOnce(throwError(() => new Error('timeout')));
        const { component } = setupComponent();
        await settleAsync();
        await component['startCheckoutAsync']('yearly', 'paddle');
        retryAction.next();
        await settleAsync();
        expect(billingService.getOverview).toHaveBeenCalledTimes(2);
        expect(billingService.createCheckoutSession.mock.calls).toEqual([
            ['yearly', 'paddle'],
            ['yearly', 'paddle'],
        ]);
        expect(fakeDocument.location.href).toBe(CHECKOUT_URL);
    });
});

describe('Premium reservation and trial recovery', () => {
    beforeEach(resetMocks);

    it('restores the active reservation when a Stars invoice closes without payment', async () => {
        miniApp = true;
        billingService.getOverview.mockReturnValue(
            of({ ...createOverview(), availableProviders: ['TelegramStars'], telegramStarsPrice: 500 }),
        );
        const { component } = setupComponent();
        await settleAsync();
        billingService.getOverview.mockReturnValue(of(pendingOrder('monthly', 'TelegramStars')));
        await component['startCheckoutAsync']('monthly', 'TelegramStars');
        expect(component['showPlans']()).toBe(false);
        expect(component['overviewViewModel']().canResumeCheckout).toBe(true);
        expect(billingService.createCheckoutSession).toHaveBeenCalledOnce();
    });

    it('recovers the trial after losing its activation response without a second POST', async () => {
        billingService.startPremiumTrial.mockReturnValueOnce(throwError(() => new Error('network')));
        const { component } = setupComponent();
        await settleAsync();
        await component['startTrialAsync']();
        billingService.getOverview.mockReturnValue(of(activeTrial()));
        authService.refreshSession.mockImplementation(refreshPremium);
        retryAction.next();
        await settleAsync();
        expect(billingService.startPremiumTrial).toHaveBeenCalledOnce();
        expect(component['overviewViewModel']().state).toBe('trial');
        expect(authService.refreshSession).toHaveBeenCalledOnce();
        expect(afterTrial).toHaveBeenCalledExactlyOnceWith('owner');
    });

    it.each(['Billing.TrialAlreadyUsed', 'Billing.TrialUnavailable'])('reconciles %s immediately', async code => {
        billingService.startPremiumTrial.mockReturnValueOnce(throwError(() => ({ error: { error: code } })));
        const { component } = setupComponent();
        await settleAsync();
        billingService.getOverview.mockReturnValue(of({ ...createOverview(), canStartPremiumTrial: false }));
        await component['startTrialAsync']();
        expect(billingService.getOverview).toHaveBeenCalledTimes(2);
        expect(component['overviewViewModel']().showStartTrial).toBe(false);
        expect(billingService.startPremiumTrial).toHaveBeenCalledOnce();
    });

    it.each([pendingOrder('yearly', 'paddle'), pendingOrder('monthly', 'TelegramStars')])(
        'requires confirmation for a different $plan $subscriptionProvider order on retry',
        async pending => {
            billingService.createCheckoutSession.mockReturnValueOnce(throwError(() => new Error('timeout')));
            const { component } = setupComponent();
            await settleAsync();
            await component['startCheckoutAsync']('monthly', 'paddle');
            billingService.getOverview.mockReturnValue(of(pending));
            retryAction.next();
            await settleAsync();
            expect(component['overviewViewModel']().canResumeCheckout).toBe(true);
            expect(paddleOpen).not.toHaveBeenCalled();
            expect(billingService.createCheckoutSession).toHaveBeenCalledOnce();
            expect(fakeDocument.location.href).toBe('');
        },
    );

    it('reopens a matching reservation after a lost checkout response', async () => {
        billingService.createCheckoutSession.mockReturnValueOnce(throwError(() => new Error('timeout')));
        const { component } = setupComponent();
        await settleAsync();
        await component['startCheckoutAsync']('monthly', 'paddle');
        billingService.getOverview.mockReturnValue(of(pendingOrder('monthly', 'Paddle')));
        retryAction.next();
        await settleAsync();
        expect(paddleOpen.mock.calls.map(([id]) => id)).toEqual(['txn_saved']);
        expect(billingService.createCheckoutSession).toHaveBeenCalledOnce();
    });
});

describe('Premium account changes', () => {
    beforeEach(resetMocks);

    it('uses the existing subscription terms even in a Mini App limited to Stars checkout', async () => {
        miniApp = true;
        billingService.getOverview.mockReturnValue(
            of({ ...paidOverview(), subscriptionProvider: 'Paddle', availableProviders: ['TelegramStars'] }),
        );
        const { component } = setupComponent();
        await settleAsync();
        expect(component['supportProvider']()).toBe('paddle');
    });

    it('loads prices on return to plans after cancellation or agreement conflict', async () => {
        billingService.getOverview.mockReturnValueOnce(of(paidOverview()));
        const { component } = setupComponent();
        await settleAsync();
        expect(paddlePreview).not.toHaveBeenCalled();
        component['applyBillingChange']({
            ...createOverview(),
            accessState: 'expired',
            paddleMonthlyPriceId: 'month',
            paddleYearlyPriceId: 'year',
            paddleClientToken: 'test_token',
        });
        expect(component['showPlans']()).toBe(true);
        expect(paddlePreview).toHaveBeenCalledOnce();
    });

    it('never replays a failed checkout after changing accounts', async () => {
        billingService.createCheckoutSession.mockReturnValueOnce(throwError(() => new Error('timeout')));
        const { component } = setupComponent();
        await settleAsync();
        await component['startCheckoutAsync']('monthly', 'paddle');
        currentAccount.set('other');
        retryAction.next();
        await settleAsync();
        expect(billingService.createCheckoutSession).toHaveBeenCalledOnce();
        expect(fakeDocument.location.href).toBe('');
    });
});

describe('Premium pricing freshness', () => {
    beforeEach(resetMocks);

    it('keeps the catalog on a background refresh until a price identifier changes', async () => {
        const catalog = {
            ...createOverview(),
            paddleClientToken: 'test_token',
            paddleMonthlyPriceId: 'pri_month',
            paddleYearlyPriceId: 'pri_year',
        };
        billingService.getOverview.mockReturnValue(of(catalog));
        const { component } = setupComponent();
        await settleAsync();
        TestBed.tick();
        expect(paddlePreview).toHaveBeenCalledOnce();
        component['onVisibilityChange']();
        await settleAsync();
        TestBed.tick();
        expect(billingService.getOverview).toHaveBeenCalledTimes(2);
        expect(paddlePreview).toHaveBeenCalledOnce();
        billingService.getOverview.mockReturnValue(of({ ...catalog, paddleYearlyPriceId: 'pri_revised' }));
        component['onVisibilityChange']();
        await settleAsync();
        TestBed.tick();
        expect(paddlePreview).toHaveBeenCalledTimes(2);
        expect(paddlePreview.mock.calls.at(-1)?.[0].yearly).toBe('pri_revised');
    });
});

describe('Premium deadline scheduling', () => {
    beforeEach(() => {
        resetMocks();
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('rechecks a distant deadline after the minute clock advances', async () => {
        const minute = 60_000;
        const deadline = new Date(Date.now() + minute + CHECKOUT_POLL_DELAY_MS).toISOString();
        billingService.getOverview.mockReturnValueOnce(of({ ...activeTrial(), premiumTrialEndUtc: deadline }));
        const { component } = setupComponent();
        await settleAsync();
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(minute);
        TestBed.tick();
        expect(billingService.getOverview).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(CHECKOUT_POLL_DELAY_MS);
        await settleAsync();
        expect(billingService.getOverview).toHaveBeenCalledTimes(2);
        expect(component['overviewViewModel']().state).toBe('free');
    });

    it('ignores the queued deadline after a replacement agreement arrives before the next render', async () => {
        vi.useRealTimers();
        vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
        const deadline = new Date(Date.now() + CHECKOUT_POLL_DELAY_MS).toISOString();
        billingService.getOverview.mockReturnValueOnce(of({ ...activeTrial(), premiumTrialEndUtc: deadline }));
        const { component } = setupComponent();
        await settleAsync();
        TestBed.tick();
        const replacement = paidOverview();
        component['applyBillingChange'](replacement);
        vi.advanceTimersByTime(CHECKOUT_POLL_DELAY_MS);
        await settleAsync();
        expect(billingService.getOverview).toHaveBeenCalledOnce();
        expect(component['overview']()).toBe(replacement);
    });
});

describe('Premium eligibility refresh', () => {
    beforeEach(() => {
        resetMocks();
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it.each(['trial', 'reservation'])('refreshes a live %s once when it expires', async kind => {
        const deadline = new Date(Date.now() + CHECKOUT_POLL_DELAY_MS).toISOString();
        const live =
            kind === 'trial'
                ? { ...activeTrial(), premiumTrialEndUtc: deadline }
                : { ...pendingOrder('monthly', 'Paddle'), pendingCheckoutUntilUtc: deadline };
        billingService.getOverview.mockReturnValueOnce(of(live));
        const { component } = setupComponent();
        await settleAsync();
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(CHECKOUT_POLL_DELAY_MS - 1);
        expect(billingService.getOverview).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(1);
        await settleAsync();
        expect(billingService.getOverview).toHaveBeenCalledTimes(2);
        expect(component['overviewViewModel']().state).toBe('free');
        expect(component['showPlans']()).toBe(true);
    });

    it('guards an expired Stars order even before a suspended timer runs', async () => {
        miniApp = true;
        billingService.getOverview.mockReturnValueOnce(
            of({ ...pendingOrder('monthly', 'TelegramStars'), pendingCheckoutUntilUtc: new Date().toISOString() }),
        );
        const { component } = setupComponent();
        await settleAsync();
        await component['resumeCheckoutAsync']();
        expect(billingService.getOverview).toHaveBeenCalledTimes(2);
        expect(billingService.createCheckoutSession).not.toHaveBeenCalled();
        expect(openInvoice).not.toHaveBeenCalled();
    });

    it('checks access only when the tab becomes visible and keeps a valid retry', async () => {
        billingService.startPremiumTrial.mockReturnValueOnce(throwError(() => new Error('network'))).mockReturnValueOnce(of(activeTrial()));
        const { component } = setupComponent();
        await settleAsync();
        await component['startTrialAsync']();
        fakeDocument.visibilityState = 'hidden';
        component['onVisibilityChange']();
        expect(billingService.getOverview).toHaveBeenCalledOnce();
        fakeDocument.visibilityState = 'visible';
        component['onVisibilityChange']();
        await settleAsync();
        expect(billingService.getOverview).toHaveBeenCalledTimes(2);
        retryAction.next();
        await settleAsync();
        expect(component['overviewViewModel']().state).toBe('trial');
    });
});

describe('Premium reservation retry', () => {
    beforeEach(resetMocks);

    it.each(['same', 'before-retry', 'during-retry'])('only reopens the original Paddle checkout (%s)', async change => {
        const original = pendingOrder('monthly', 'Paddle');
        const replacement = { ...original, paddleTransactionId: 'txn_replacement' };
        billingService.getOverview.mockReturnValue(of(original));
        paddleOpen.mockRejectedValueOnce(new Error('provider unavailable'));
        const { component } = setupComponent();
        await settleAsync();
        await component['resumeCheckoutAsync']();
        expectCheckoutErrorToast();

        if (change === 'before-retry') {
            billingService.getOverview.mockReturnValue(of(replacement));
        }
        component['onVisibilityChange']();
        await settleAsync();
        if (change === 'during-retry') {
            billingService.getOverview.mockReturnValue(of(replacement));
        }
        retryAction.next();
        await settleAsync();
        const expected = change === 'same' ? ['txn_saved', 'txn_saved'] : ['txn_saved'];
        expect(paddleOpen.mock.calls.map(([id]) => id)).toEqual(expected);
        expect(billingService.createCheckoutSession).not.toHaveBeenCalled();
        expect(component['overviewViewModel']().canResumeCheckout).toBe(true);
        expect(component['errorMessage']()).toBeNull();
    });
});

describe('Premium checkout policy', () => {
    beforeEach(resetMocks);

    it('recovers an abandoned Paddle overlay and lets the user choose plans again after the reservation expires', async () => {
        const pending = {
            ...createOverview(),
            accessState: 'free',
            checkoutBlockReason: 'checkout_pending',
            subscriptionStatus: 'pending_checkout',
            subscriptionProvider: 'paddle',
            manageBillingAvailable: true,
            paddleTransactionId: 'txn_saved',
            paddleClientToken: 'test_token',
        };
        queryParams = { _ptxn: 'txn_saved' };
        billingService.getOverview.mockReturnValueOnce(of(pending));
        const { component } = setupComponent();
        await settleAsync();
        expect(component['showPlans']()).toBe(false);
        expect(component['checkoutBlocked']()).toBe(true);
        expect(component['overviewViewModel']().canResumeCheckout).toBe(true);
        await component['startCheckoutAsync']('monthly', 'paddle');
        await component['resumeCheckoutAsync']();
        expect(paddleOpen.mock.calls.map(([id]) => id)).toEqual(['txn_saved', 'txn_saved']);
        expect(billingService.createCheckoutSession).not.toHaveBeenCalled();
        billingService.getOverview.mockReturnValueOnce(of({ ...pending, checkoutBlockReason: null, paddleTransactionId: null }));
        await component['checkPaymentAsync']();
        expect(component['checkoutBlocked']()).toBe(false);
        expect(component['showPlans']()).toBe(true);
        expect(component['overviewViewModel']().canResumeCheckout).toBe(false);
    });

    it('does not open a returned transaction when the authoritative reservation belongs to another checkout', async () => {
        queryParams = { _ptxn: 'txn_other' };
        billingService.getOverview.mockReturnValue(
            of({
                ...createOverview(),
                accessState: 'free',
                checkoutBlockReason: 'checkout_pending',
                subscriptionProvider: 'paddle',
                paddleTransactionId: 'txn_own',
                paddleClientToken: 'test_token',
            }),
        );
        setupComponent();
        await settleAsync();
        expect(paddleOpen).not.toHaveBeenCalled();
    });

    it.each(['renewal_pending', 'payment_pending', 'email_required', 'telegram_required', 'paused'])(
        'honors the server block %s even when the provider is configured',
        async reason => {
            billingService.getOverview.mockReturnValue(of({ ...createOverview(), accessState: 'free', checkoutBlockReason: reason }));
            const { component } = setupComponent();
            await settleAsync();
            expect(component['showPlans']()).toBe(false);
            await component['startCheckoutAsync']('monthly', 'paddle');
            expect(billingService.createCheckoutSession).not.toHaveBeenCalled();
        },
    );

    it('prevents duplicate Stars renewal even for an older API without checkout policy fields', async () => {
        miniApp = true;
        billingService.getOverview.mockReturnValue(
            of({
                ...createOverview(),
                subscriptionProvider: 'TelegramStars',
                subscriptionStatus: 'past_due',
                availableProviders: ['TelegramStars'],
                telegramStarsPrice: 500,
            }),
        );
        const { component } = setupComponent();
        await settleAsync();
        expect(component['paymentPending']()).toBe(true);
        await component['startCheckoutAsync']('monthly', 'TelegramStars');
        expect(billingService.createCheckoutSession).not.toHaveBeenCalled();
    });
});

describe('PremiumAccessPageComponent trial pricing on checkout return', () => {
    beforeEach(resetMocks);
    afterEach(() => {
        vi.useRealTimers();
    });

    it('keeps access to the trial but blocks another payment until the provider response is confirmed', async () => {
        vi.useFakeTimers();
        authService.isPremium.set(true);
        queryParams = { checkout: 'success' };
        billingService.getOverview.mockReturnValue(
            of({
                ...createOverview(),
                isPremium: true,
                premiumTrialActive: true,
                manageBillingAvailable: false,
                subscriptionStatus: null,
                paddleClientToken: 'test_token',
                paddleMonthlyPriceId: 'pri_month',
                paddleYearlyPriceId: 'pri_year',
            }),
        );
        const { component } = setupComponent();
        await settleAsync();
        await vi.advanceTimersByTimeAsync(CHECKOUT_POLL_DELAY_MS * CHECKOUT_POLL_ATTEMPTS);
        vi.useRealTimers();
        TestBed.tick();
        await TestBed.inject(ApplicationRef).whenStable();

        expect(billingService.getOverview).toHaveBeenCalledTimes(CHECKOUT_POLL_ATTEMPTS + 1);
        expect(afterPremium).not.toHaveBeenCalled();
        expect(paddlePreview).not.toHaveBeenCalled();
        expect(component['paymentPending']()).toBe(true);
        expect(component['showPlans']()).toBe(false);
        expect(component['checkoutReturnState']()).toBeNull();
        expect(toastService.success).not.toHaveBeenCalled();
        await component['startCheckoutAsync']('monthly', 'paddle');
        expect(billingService.createCheckoutSession).not.toHaveBeenCalled();
    });
});

describe('PremiumAccessPageComponent checkout return', () => {
    beforeEach(resetMocks);

    it('handles successful checkout return state and removes query params', async () => {
        queryParams = { checkout: 'success' };
        const premiumOverview = { ...createOverview(), isPremium: true, subscriptionStatus: 'active' };
        billingService.getOverview.mockReturnValue(of(premiumOverview));
        authService.refreshSession.mockImplementation(refreshPremium);
        const { component } = setupComponent();
        await settleAsync();

        expect(authService.refreshSession).toHaveBeenCalled();
        expect(afterPremium).toHaveBeenCalledExactlyOnceWith('owner');
        expect(component['overview']()).toEqual(premiumOverview);
        expect(component['checkoutReturnState']()).toBe('success');
        expect(toastService.success).toHaveBeenCalledWith('PREMIUM_PAGE.BANNERS.CHECKOUT_SUCCESS_MESSAGE');
        expect(router.navigate).toHaveBeenCalledWith([], {
            relativeTo: routeStub,
            queryParams: {},
            replaceUrl: true,
        });
    });

    it('reports a canceled checkout and clears the return URL without refreshing access', async () => {
        checkoutOwner = 'owner';
        queryParams = { checkout: 'canceled' };
        const { component } = setupComponent();
        await settleAsync();

        expect(component['checkoutReturnState']()).toBe('canceled');
        expect(checkoutOwner).toBeNull();
        expect(afterPremium).not.toHaveBeenCalled();
        expect(component['isPremium']()).toBe(false);
        expect(authService.refreshSession).not.toHaveBeenCalled();
        expect(toastService.info).toHaveBeenCalledWith('PREMIUM_PAGE.BANNERS.CHECKOUT_CANCELED_MESSAGE');
        expect(router.navigate).toHaveBeenCalledWith([], {
            relativeTo: routeStub,
            queryParams: {},
            replaceUrl: true,
        });
    });

    it('uses the confirmed checkout overview without requesting it again', async () => {
        queryParams = { checkout: 'success' };
        const premiumOverview = { ...createOverview(), isPremium: true, subscriptionStatus: 'active' };
        billingService.getOverview
            .mockReturnValueOnce(of(premiumOverview))
            .mockReturnValueOnce(throwError(() => new Error('Network down')));
        const { component } = setupComponent();
        await settleAsync();

        expect(authService.refreshSession).toHaveBeenCalled();
        expect(billingService.getOverview).toHaveBeenCalledOnce();
        expect(component['overview']()).toEqual(premiumOverview);
        expect(component['errorMessage']()).toBeNull();
        expect(component['isLoading']()).toBe(false);
    });

    it('keeps the confirmed overview and exposes a retry when account access refresh fails', async () => {
        queryParams = { checkout: 'success' };
        const premiumOverview = { ...createOverview(), isPremium: true, subscriptionStatus: 'active' };
        billingService.getOverview.mockReturnValue(of(premiumOverview));
        authService.refreshSession.mockReturnValueOnce(of(false));
        const { component } = setupComponent();
        await settleAsync();

        expect(billingService.getOverview).toHaveBeenCalledOnce();
        expect(component['overview']()).toEqual(premiumOverview);
        expect(component['errorMessage']()).toBe('PREMIUM_PAGE.ERROR_ACCESS_REFRESH');
        expect(afterPremium).not.toHaveBeenCalled();

        await component['retryAfterErrorAsync']();

        expect(billingService.getOverview).toHaveBeenCalledTimes(2);
        expect(authService.refreshSession).toHaveBeenCalledTimes(2);
        expect(component['errorMessage']()).toBeNull();
    });
});

describe('PremiumAccessPageComponent delayed checkout activation', () => {
    beforeEach(() => {
        resetMocks();
        vi.useFakeTimers();
        queryParams = { checkout: 'success' };
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('waits for the next activation poll before refreshing newly granted access', async () => {
        const premiumOverview = { ...createOverview(), isPremium: true, subscriptionStatus: 'active' };
        billingService.getOverview.mockReturnValueOnce(of(createOverview())).mockReturnValue(of(premiumOverview));
        authService.refreshSession.mockImplementation(() => {
            authService.isPremium.set(true);
            return of(true);
        });
        const { component } = setupComponent();
        await settleAsync();
        expect(billingService.getOverview).toHaveBeenCalledTimes(1);
        expect(authService.refreshSession).not.toHaveBeenCalled();
        expect(router.navigate).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(CHECKOUT_POLL_DELAY_MS - 1);
        expect(billingService.getOverview).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        await settleAsync();
        expect(authService.refreshSession).toHaveBeenCalledOnce();
        expect(billingService.getOverview).toHaveBeenCalledTimes(DELAYED_ACTIVATION_OVERVIEW_READS);
        expect(afterPremium).toHaveBeenCalledExactlyOnceWith('owner');
        expect(component['overview']()).toEqual(premiumOverview);
        expect(component['isLoading']()).toBe(false);
        expect(router.navigate).toHaveBeenCalledWith([], { relativeTo: routeStub, queryParams: {}, replaceUrl: true });
    });
});

describe('Premium checkout wait reconciliation', () => {
    beforeEach(() => {
        resetMocks();
        vi.useFakeTimers();
        queryParams = { checkout: 'success' };
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it.each(['deadline', 'legacy', 'during-poll', 'tab-return', 'payment_pending', 'renewal_pending'])(
        'reconciles the reservation after an unconfirmed checkout return (%s)',
        async scenario => {
            const polling = CHECKOUT_POLL_ATTEMPTS * CHECKOUT_POLL_DELAY_MS;
            const remaining = scenario === 'during-poll' ? -CHECKOUT_POLL_DELAY_MS : CHECKOUT_POLL_DELAY_MS;
            const pending = {
                ...pendingOrder('monthly', 'Paddle'),
                pendingCheckoutUntilUtc: new Date(Date.now() + polling + remaining).toISOString(),
            };
            const processing = scenario === 'payment_pending' || scenario === 'renewal_pending';
            const next = {
                ...createOverview(),
                accessState: scenario === 'legacy' ? null : 'free',
                checkoutBlockReason: processing ? scenario : null,
                paddleClientToken: 'test_token',
                paddleMonthlyPriceId: 'month',
                paddleYearlyPriceId: 'year',
            };
            billingService.getOverview.mockReturnValue(of(pending));
            const { component } = setupComponent();
            await settleAsync();
            await vi.advanceTimersByTimeAsync(polling - CHECKOUT_POLL_DELAY_MS);
            if (scenario === 'during-poll') {
                billingService.getOverview.mockReturnValue(of(next));
            }
            await vi.advanceTimersByTimeAsync(CHECKOUT_POLL_DELAY_MS);
            await settleAsync();
            TestBed.tick();
            billingService.getOverview.mockReturnValue(of(next));
            if (scenario === 'tab-return') {
                component['onVisibilityChange']();
            } else {
                await vi.advanceTimersByTimeAsync(CHECKOUT_POLL_DELAY_MS);
            }
            await settleAsync();
            expect(component['paymentPending']()).toBe(processing);
            expect(component['showPlans']()).toBe(!processing);
            expect(paddlePreview).toHaveBeenCalledTimes(processing ? 0 : 1);
            expect(toastService.success).not.toHaveBeenCalled();
            expect(billingService.createCheckoutSession).not.toHaveBeenCalled();
        },
    );
});

describe('PremiumAccessPageComponent activation polling recovery', () => {
    beforeEach(() => {
        resetMocks();
        vi.useFakeTimers();
        queryParams = { checkout: 'success' };
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('reports payment only on a confirmed manual recheck after an unconfirmed provider return', async () => {
        const { component } = setupComponent();
        await settleAsync();
        expect(component['paymentPending']()).toBe(true);
        expect(component['checkingPayment']()).toBe(true);
        await vi.advanceTimersByTimeAsync(CHECKOUT_POLL_DELAY_MS * CHECKOUT_POLL_ATTEMPTS);
        expect(component['checkingPayment']()).toBe(false);
        expect(component['paymentPending']()).toBe(true);
        expect(component['checkoutReturnState']()).toBeNull();
        expect(toastService.success).not.toHaveBeenCalled();
        authService.refreshSession.mockImplementation(refreshPremium);
        billingService.getOverview.mockReturnValue(of({ ...paidOverview(), accessState: 'paid' }));
        await component['checkPaymentAsync']();
        expect(toastService.success).toHaveBeenCalledExactlyOnceWith('PREMIUM_PAGE.BANNERS.CHECKOUT_SUCCESS_MESSAGE');
        expect(component['paymentPending']()).toBe(false);
        expect(component['checkoutReturnState']()).toBe('success');
        expect(afterPremium).toHaveBeenCalledExactlyOnceWith('owner');
    });

    it('stops activation polling at its limit and refreshes the session once before the normal overview load', async () => {
        const { component } = setupComponent();
        await settleAsync();
        await vi.advanceTimersByTimeAsync(CHECKOUT_POLL_DELAY_MS * (CHECKOUT_POLL_ATTEMPTS - 1));
        expect(billingService.getOverview).toHaveBeenCalledTimes(CHECKOUT_POLL_ATTEMPTS);
        expect(authService.refreshSession).not.toHaveBeenCalled();
        expect(router.navigate).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(CHECKOUT_POLL_DELAY_MS);
        await settleAsync();
        expect(authService.refreshSession).toHaveBeenCalledOnce();
        expect(billingService.getOverview).toHaveBeenCalledTimes(CHECKOUT_POLL_ATTEMPTS + 1);
        expect(component['isPremium']()).toBe(false);
        expect(component['isLoading']()).toBe(false);
        expect(router.navigate).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(CHECKOUT_POLL_DELAY_MS * CHECKOUT_POLL_ATTEMPTS);
        expect(billingService.getOverview).toHaveBeenCalledTimes(CHECKOUT_POLL_ATTEMPTS + 1);
    });

    it('falls back to one session refresh after a polling read fails and then reloads the overview', async () => {
        billingService.getOverview.mockReturnValueOnce(throwError(() => new Error('Activation read failed')));
        const { component } = setupComponent();
        await settleAsync();
        expect(authService.refreshSession).toHaveBeenCalledOnce();
        expect(billingService.getOverview).toHaveBeenCalledTimes(2);
        expect(component['overview']()).toEqual(createOverview());
        expect(component['errorMessage']()).toBeNull();
        expect(router.navigate).toHaveBeenCalledWith([], { relativeTo: routeStub, queryParams: {}, replaceUrl: true });
        await vi.advanceTimersByTimeAsync(CHECKOUT_POLL_DELAY_MS * CHECKOUT_POLL_ATTEMPTS);
        expect(billingService.getOverview).toHaveBeenCalledTimes(2);
    });
});

describe('PremiumAccessPageComponent Paddle transaction return', () => {
    beforeEach(() => {
        resetMocks();
        queryParams = { _ptxn: 'txn_returned' };
    });
    afterEach(() => {
        environment.paddleClientToken = DEFAULT_PADDLE_CLIENT_TOKEN;
    });

    it.each([
        { token: ' test_checkout ', expectedEnvironment: 'sandbox', language: 'ru' },
        { token: ' live_checkout ', expectedEnvironment: 'production', language: 'en' },
    ])(
        'opens the returned transaction in $expectedEnvironment with its token and locale',
        async ({ token, expectedEnvironment, language }) => {
            currentLanguage = language;
            environment.paddleClientToken = 'test_environment_fallback';
            billingService.getOverview.mockReturnValue(of({ ...createOverview(), paddleClientToken: token }));
            setupComponent();
            await settleAsync();
            expect(paddleOpen).toHaveBeenCalledExactlyOnceWith(
                'txn_returned',
                { token: token.trim(), environment: expectedEnvironment, locale: language },
                expect.objectContaining({ destroyed: false }),
            );
            expect(router.navigate).toHaveBeenCalledWith([], { relativeTo: routeStub, queryParams: {}, replaceUrl: true });
            expect(billingService.createCheckoutSession).not.toHaveBeenCalled();
        },
    );

    it('uses the configured client token when the overview has no client token', async () => {
        environment.paddleClientToken = ' live_fallback ';
        setupComponent();
        await settleAsync();
        expect(paddleOpen).toHaveBeenCalledExactlyOnceWith(
            'txn_returned',
            { token: 'live_fallback', environment: 'production', locale: 'en' },
            expect.objectContaining({ destroyed: false }),
        );
        expect(router.navigate).toHaveBeenCalledOnce();
    });

    it('opens the returned transaction with the configured token after an initial overview failure', async () => {
        environment.paddleClientToken = 'test_environment_fallback';
        billingService.getOverview.mockReturnValue(throwError(() => new Error('Overview unavailable')));
        setupComponent();
        await settleAsync();

        expect(paddleOpen).toHaveBeenCalledExactlyOnceWith(
            'txn_returned',
            { token: 'test_environment_fallback', environment: 'sandbox', locale: 'en' },
            expect.objectContaining({ destroyed: false }),
        );
        expect(router.navigate).toHaveBeenCalledOnce();
    });

    it('leaves the returned transaction pending during price retry and opens it after successful error recovery', async () => {
        environment.paddleClientToken = '';
        const { component } = setupComponent();
        await settleAsync();
        const overviewWithToken = { ...createOverview(), paddleClientToken: 'test_checkout' };

        billingService.getOverview.mockReturnValue(of(overviewWithToken));
        await component['retryPricesAsync']();
        expect(billingService.getOverview).toHaveBeenCalledTimes(2);
        expect(paddleOpen).not.toHaveBeenCalled();

        billingService.getOverview.mockReturnValueOnce(throwError(() => new Error('Overview unavailable')));
        await component['retryAfterErrorAsync']();
        expect(paddleOpen).not.toHaveBeenCalled();
        expect(router.navigate).not.toHaveBeenCalled();

        await component['retryAfterErrorAsync']();
        expect(paddleOpen).toHaveBeenCalledOnce();
        expect(router.navigate).toHaveBeenCalledOnce();
    });

    it('shows a recoverable error without opening checkout or clearing the transaction when no client token exists', async () => {
        environment.paddleClientToken = '';
        const { component } = setupComponent();
        await settleAsync();
        expect(paddleOpen).not.toHaveBeenCalled();
        expect(component['errorMessage']()).toBe('PREMIUM_PAGE.ERROR_CHECKOUT');
        expectCheckoutErrorToast();
        expect(router.navigate).not.toHaveBeenCalled();
    });
});

describe('PremiumAccessPageComponent Paddle transaction failures and SSR', () => {
    beforeEach(() => {
        resetMocks();
        queryParams = { _ptxn: 'txn_returned' };
        billingService.getOverview.mockReturnValue(of({ ...createOverview(), paddleClientToken: 'test_checkout' }));
    });

    it('reports provider failure and retains the returned transaction for retry', async () => {
        paddleOpen.mockRejectedValue(new Error('Paddle unavailable'));
        const { component } = setupComponent();
        await settleAsync();
        expect(paddleOpen).toHaveBeenCalledOnce();
        expect(component['errorMessage']()).toBe('PREMIUM_PAGE.ERROR_CHECKOUT');
        expectCheckoutErrorToast();
        expect(router.navigate).not.toHaveBeenCalled();
    });

    it('does not open a Paddle transaction or rewrite its URL during server rendering', async () => {
        const { component } = setupComponent('server');
        await settleAsync();
        expect(billingService.getOverview).toHaveBeenCalledOnce();
        expect(paddleOpen).not.toHaveBeenCalled();
        expect(router.navigate).not.toHaveBeenCalled();
        expect(component['errorMessage']()).toBeNull();
    });
});

const afterTrial = vi.fn();
const afterPremium = vi.fn();
const currentAccount = signal<string | null>(null);
let checkoutOwner: string | null;

function paidOverview(): BillingOverview {
    return { ...createOverview(), isPremium: true, subscriptionStatus: 'active' };
}

function expectCheckoutErrorToast(): void {
    expect(toastService.error).toHaveBeenCalledWith(
        'PREMIUM_PAGE.ERROR_CHECKOUT',
        expect.objectContaining({ action: 'PREMIUM_PAGE.RETRY_ACTION' }),
    );
}

function refreshPremium(): Observable<boolean> {
    authService.isPremium.set(true);
    return of(true);
}

function resetMocks(): void {
    openTrialDialog.mockReset().mockReturnValue({ afterClosed: () => of(true), close: vi.fn() });
    afterTrial.mockClear();
    afterPremium.mockClear();
    currentAccount.set('owner');
    checkoutOwner = null;
    miniApp = false;
    openInvoice = vi.fn().mockResolvedValue('cancelled');
    currentLanguage = 'en';
    paddlePreview = vi.fn().mockResolvedValue({
        monthly: { formattedTotal: '$8.00', currencyCode: 'USD' },
        yearly: { formattedTotal: '$80.00', currencyCode: 'USD' },
    });
    paddleOpen = vi.fn(async () => {
        await waitForAsyncTasksAsync();
    });
    billingService = {
        getOverview: vi.fn(() => of(createOverview())),
        startPremiumTrial: vi.fn(() => of(createOverview())),
        createCheckoutSession: vi.fn((plan: BillingPlan) => of({ sessionId: 'session-1', url: CHECKOUT_URL, plan })),
        createPortalSession: vi.fn(() => of({ url: PORTAL_URL })),
    };
    authService = {
        isPremium: signal(false),
        refreshSession: vi.fn<() => Observable<boolean>>(() => of(true)),
    };
    retryAction = new Subject<void>();
    toastService = {
        success: vi.fn(),
        info: vi.fn(),
        error: vi.fn(() => ({ dismiss: vi.fn(), onAction: (): Observable<void> => retryAction.asObservable() })),
    };
    router = {
        navigate: vi.fn(async () => {
            await waitForAsyncTasksAsync();
            return true;
        }),
    };
    fakeDocument = {
        visibilityState: 'visible',
        getElementById: (): null => null,
        location: {
            href: '',
        },
    };
    queryParams = {};
}

function setupComponent(platformId: 'browser' | 'server' = 'browser'): {
    component: PremiumAccessPageComponent;
} {
    routeStub = {
        snapshot: {
            queryParamMap: convertToParamMap(queryParams),
        },
    };

    TestBed.configureTestingModule({
        providers: getPremiumAccessPageProviders(platformId),
    });
    const component = TestBed.runInInjectionContext(() => new PremiumAccessPageComponent());

    return {
        component,
    };
}

function getPremiumAccessPageProviders(platformId: 'browser' | 'server'): unknown[] {
    return [
        PremiumPlanPricingFacade,
        { provide: PremiumBillingFacade, useValue: billingService },
        { provide: TelegramWebAppService, useValue: { isMiniAppLaunch: () => miniApp, openInvoiceAsync: openInvoice } },
        {
            provide: PaddleCheckoutService,
            useValue: {
                previewPlanPricesAsync: paddlePreview,
                openTransactionCheckoutAsync: paddleOpen,
            },
        },
        { provide: WeeklyAnalysisInvitationService, useValue: { account: currentAccount, afterTrial, afterPremium } },
        {
            provide: BrowserStorageService,
            useValue: {
                getItem: (): string | null => checkoutOwner,
                setItem: (_scope: string, _key: string, value: string): void => {
                    checkoutOwner = value;
                },
                removeItem: (): void => {
                    checkoutOwner = null;
                },
            },
        },
        { provide: AuthService, useValue: authService },
        { provide: FdUiDialogService, useValue: { open: openTrialDialog } },
        { provide: FdUiToastService, useValue: toastService },
        { provide: TranslateService, useValue: createTranslateServiceStub() },
        { provide: ActivatedRoute, useValue: routeStub },
        { provide: Router, useValue: router },
        { provide: DOCUMENT, useValue: fakeDocument },
        { provide: PLATFORM_ID, useValue: platformId },
    ];
}

function createTranslateServiceStub(): {
    onLangChange: typeof NEVER;
    getCurrentLang: () => string;
    getFallbackLang: () => string;
    instant: (key: string) => string;
} {
    return {
        onLangChange: NEVER,
        getCurrentLang: (): string => currentLanguage,
        getFallbackLang: (): string => 'en',
        instant: (key: string): string => key,
    };
}

async function settleAsync(): Promise<void> {
    for (let index = 0; index < ASYNC_SETTLE_TURNS; index++) {
        await waitForAsyncTasksAsync();
    }
}

function activeTrial(): BillingOverview {
    return { ...createOverview(), accessState: 'trial', isPremium: true, premiumTrialActive: true, canStartPremiumTrial: false };
}

function pendingOrder(plan: BillingPlan, provider: BillingProvider): BillingOverview {
    return {
        ...createOverview(),
        accessState: 'free',
        subscriptionStatus: 'pending_checkout',
        checkoutBlockReason: 'checkout_pending',
        subscriptionProvider: provider,
        availableProviders: [provider],
        plan,
        paddleTransactionId: provider.toLowerCase() === 'paddle' ? 'txn_saved' : null,
        paddleClientToken: 'test_token',
        telegramStarsPrice: 500,
    };
}

function createOverview(): BillingOverview {
    return {
        isPremium: false,
        subscriptionStatus: null,
        plan: null,
        subscriptionProvider: null,
        currentPeriodStartUtc: null,
        currentPeriodEndUtc: null,
        nextBillingAttemptUtc: null,
        cancelAtPeriodEnd: false,
        renewalEnabled: false,
        manageBillingAvailable: false,
        premiumTrialStartUtc: null,
        premiumTrialEndUtc: null,
        premiumTrialActive: false,
        premiumTrialUsed: false,
        canStartPremiumTrial: true,
        provider: 'none',
        paddleClientToken: null,
        availableProviders: ['paddle'],
    };
}

describe('Premium access invitation lifecycle', () => {
    beforeEach(resetMocks);

    it('ignores a trial response resolved just before the page is destroyed', async () => {
        const { component } = setupComponent();
        await settleAsync();
        const pending = component['startTrialAsync']();
        TestBed.resetTestingModule();
        await pending;
        expect(authService.refreshSession).not.toHaveBeenCalled();
        expect(afterTrial).not.toHaveBeenCalled();
    });

    it('refreshes a paid subscription without showing a trial invitation', async () => {
        const paid = { ...createOverview(), isPremium: true, premiumTrialActive: false };
        billingService.startPremiumTrial.mockReturnValue(of(paid));
        const { component } = setupComponent();
        await settleAsync();
        await component['startTrialAsync']();
        expect(component['overview']()).toEqual(paid);
        expect(authService.refreshSession).toHaveBeenCalled();
        expect(afterTrial).not.toHaveBeenCalled();
    });

    it('drops a late account overview when the session owner changes', async () => {
        const pending = new Subject<BillingOverview>();
        billingService.getOverview.mockReturnValue(pending);
        const { component } = setupComponent();
        expect(component['cardLoading']()).toBe('initial');
        currentAccount.set('replacement');
        pending.next(createOverview());
        pending.complete();
        await settleAsync();
        expect(component['overview']()).toBeNull();
        expect(component['cardLoading']()).toBe('idle');
    });

    it('retains a newer billing update when an earlier overview arrives', async () => {
        const { component } = setupComponent();
        await settleAsync();
        const pending = component['retryAfterErrorAsync']();
        const paid = { ...createOverview(), isPremium: true };
        component['applyBillingChange'](paid);
        await pending;
        expect(component['overview']()).toBe(paid);
        expect(component['isLoading']()).toBe(false);
    });
});

describe('Premium weekly invitation after payment', () => {
    beforeEach(resetMocks);

    it('blocks stale checkout actions for an already paid subscriber', async () => {
        billingService.getOverview.mockReturnValue(of(paidOverview()));
        authService.isPremium.set(true);
        const { component } = setupComponent();
        await settleAsync();
        await component['startCheckoutAsync']('monthly', 'paddle');
        expect(billingService.createCheckoutSession).not.toHaveBeenCalled();
        expect(checkoutOwner).toBeNull();
        expect(afterPremium).not.toHaveBeenCalled();
    });

    it('does not hand a checkout to a different account after the payment request', async () => {
        const { component } = setupComponent();
        await settleAsync();
        const request = component['startCheckoutAsync']('monthly', 'paddle');
        currentAccount.set('other');
        await request;
        expect(fakeDocument.location.href).toBe('');
        expect(checkoutOwner).toBeNull();
    });
});

describe('Premium invitation on checkout return', () => {
    beforeEach(resetMocks);

    it('consumes a trial upgrade once even if the return session already has Premium', async () => {
        authService.isPremium.set(true);
        billingService.getOverview.mockReturnValue(of({ ...createOverview(), isPremium: true, premiumTrialActive: true }));
        const { component } = setupComponent();
        await settleAsync();
        await component['startCheckoutAsync']('monthly', 'paddle');
        expect(checkoutOwner).toBe('owner');
        expect(afterPremium).not.toHaveBeenCalled();

        TestBed.resetTestingModule();
        queryParams = { checkout: 'success' };
        billingService.getOverview.mockReturnValue(of({ ...paidOverview(), premiumTrialActive: true }));
        setupComponent();
        await settleAsync();
        expect(afterPremium).toHaveBeenCalledExactlyOnceWith('owner');
        expect(checkoutOwner).toBeNull();

        TestBed.resetTestingModule();
        setupComponent();
        await settleAsync();
        expect(afterPremium).toHaveBeenCalledOnce();
    });

    it('does not invite on a normal overview read that refreshes a stale session', async () => {
        billingService.getOverview.mockReturnValue(of(paidOverview()));
        authService.refreshSession.mockImplementation(refreshPremium);
        setupComponent();
        await settleAsync();
        expect(authService.isPremium()).toBe(true);
        expect(afterPremium).not.toHaveBeenCalled();
    });

    it('ignores a checkout belonging to another account even if the new session gains access', async () => {
        checkoutOwner = 'other';
        queryParams = { checkout: 'success' };
        authService.refreshSession.mockImplementation(refreshPremium);
        billingService.getOverview.mockReturnValue(of(paidOverview()));
        setupComponent();
        await settleAsync();
        expect(checkoutOwner).toBeNull();
        expect(afterPremium).not.toHaveBeenCalled();
    });

    it('drops the invitation after the session changes owner during refresh', async () => {
        queryParams = { checkout: 'success' };
        authService.refreshSession.mockImplementation(() => {
            currentAccount.set('other');
            return refreshPremium();
        });
        billingService.getOverview.mockReturnValue(of(paidOverview()));
        setupComponent();
        await settleAsync();
        expect(authService.refreshSession).toHaveBeenCalledOnce();
        expect(afterPremium).not.toHaveBeenCalled();
    });

    it('does not invite from a paid overview superseded during the refresh', async () => {
        queryParams = { checkout: 'success' };
        billingService.getOverview.mockReturnValue(of(paidOverview()));
        const { component } = setupComponent();
        authService.refreshSession.mockImplementation(() => {
            component['applyBillingChange'](createOverview());
            return refreshPremium();
        });
        await settleAsync();
        expect(component['isPremium']()).toBe(false);
        expect(afterPremium).not.toHaveBeenCalled();
    });
});

import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, PLATFORM_ID, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiCardComponent, FdUiCardContentDirective, fdUiCardLoading, FdUiCardSkeletonDirective, FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { type FdUiToastRef, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, interval, map, NEVER, type Observable, timer } from 'rxjs';

import { environment } from '../../../../../environments/environment';
import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { AuthService } from '../../../../services/auth.service';
import { TelegramWebAppService } from '../../../../shared/auth/telegram-web-app.service';
import { resolveTranslateLanguage } from '../../../../shared/i18n/translate-language.utils';
import { translatedMessage } from '../../../../shared/i18n/translated-message';
import { resolveAppLocale } from '../../../../shared/lib/locale.constants';
import { MS_PER_MINUTE } from '../../../../shared/lib/time.constants';
import type { BillingOverview, BillingPlan, BillingProvider } from '../../../../shared/models/billing.models';
import { BrowserStorageService } from '../../../../shared/platform/browser-storage.service';
import { WeeklyAnalysisInvitationService } from '../../../../shared/privacy/weekly-analysis-invitation.service';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { scrollElementIntoView } from '../../../../shared/ui/scroll/scroll-element-into-view';
import { PremiumTrialDialogComponent } from '../../dialogs/trial/premium-trial-dialog';
import { PaddleCheckoutService } from '../../lib/paddle-checkout.service';
import { PremiumBillingFacade } from '../../lib/premium-billing.facade';
import { PremiumPlanPricingFacade } from '../../lib/premium-plan-pricing.facade';
import { PremiumAccessBannersComponent } from '../premium-access-sections/access-banners/premium-access-banners';
import { PremiumBenefitsCardComponent } from '../premium-access-sections/benefits-card/premium-benefits-card';
import { PremiumDetailsCardComponent } from '../premium-access-sections/details-card/premium-details-card';
import { PremiumOverviewCardComponent } from '../premium-access-sections/overview-card/premium-overview-card';
import { PremiumPlansCardComponent } from '../premium-access-sections/plans-card/premium-plans-card';
import { PremiumSupportCardComponent } from '../premium-access-sections/support-card/premium-support-card';
import type {
    PremiumCheckoutRequest,
    PremiumOverviewCardViewModel,
    PremiumPlanCardViewModel,
} from './premium-access-lib/premium-access.types';
import { formatCheckoutDeadline, formatPremiumMediumDate, premiumTrialDaysLeft } from './premium-access-lib/premium-access-date.utils';
import { resolvePremiumErrorMessage } from './premium-access-lib/premium-access-error.utils';
import {
    hasConfirmedPayment,
    isPaymentPending,
    matchesPremiumOrder,
    nextPremiumRefresh,
    paymentWaitEnded,
    premiumCheckoutBlock,
    premiumPeriodEnd,
} from './premium-access-lib/premium-access-policy';
import { buildPremiumOverviewCardViewModel, buildPremiumPlanCards } from './premium-access-lib/premium-access-view.mapper';
import { premiumAccessTour } from './premium-access-tour';

type ResumeOrder = { transactionId: string; plan: BillingPlan | null };
type PremiumRetry = 'overview' | 'trial' | 'portal' | 'status' | ResumeOrder | PremiumCheckoutRequest;

function matchesReservation(order: ResumeOrder, overview: BillingOverview | null): boolean {
    return (
        overview?.subscriptionProvider?.toLowerCase() === 'paddle' &&
        overview.paddleTransactionId?.trim() === order.transactionId &&
        overview.plan === order.plan
    );
}

@Component({
    selector: 'fd-premium-access-page',
    imports: [
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FdPageContainerDirective,
        PageBodyComponent,
        PageHeaderComponent,
        PageSkeletonComponent,
        TranslatePipe,
        FdUiHintDirective,
        FdUiButtonComponent,
        PremiumAccessBannersComponent,
        PremiumOverviewCardComponent,
        PremiumPlansCardComponent,
        PremiumBenefitsCardComponent,
        PremiumDetailsCardComponent,
        PremiumSupportCardComponent,
    ],
    templateUrl: './premium-access-page.html',
    styleUrl: './premium-access-page.scss',
    providers: [PremiumPlanPricingFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(document:visibilitychange)': 'onVisibilityChange()' },
})
export class PremiumAccessPageComponent {
    private static readonly CheckoutActivationPollAttempts = 6;
    private static readonly CheckoutActivationPollDelayMs = 1500;
    private static readonly CheckoutOwnerKey = 'fd_premium_checkout_owner';

    private readonly billingService = inject(PremiumBillingFacade);
    private readonly telegram = inject(TelegramWebAppService);
    private readonly paddleCheckoutService = inject(PaddleCheckoutService);
    protected readonly pricing = inject(PremiumPlanPricingFacade);
    private readonly authService = inject(AuthService);
    private readonly storage = inject(BrowserStorageService);
    private readonly invitations = inject(WeeklyAnalysisInvitationService);
    private readonly toastService = inject(FdUiToastService);
    private readonly translateService = inject(TranslateService);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly document = inject(DOCUMENT);
    private readonly platformId = inject(PLATFORM_ID);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);

    private readonly isBrowser = isPlatformBrowser(this.platformId);

    private readonly pageOwner = this.invitations.account();
    private readonly accountOverview = signal<BillingOverview | null>(null);
    protected readonly overview = computed(() => (this.pageOwner === this.invitations.account() ? this.accountOverview() : null));
    protected readonly isLoading = signal(true);
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.isLoading(), this.overview() !== null));
    protected readonly checkoutLoadingPlan = signal<BillingPlan | null>(null);
    protected readonly portalLoading = signal(false);
    protected readonly trialLoading = signal(false);
    protected readonly checkingPayment = signal(false);
    private readonly refreshAt = signal<number | null>(null);
    protected readonly selectedProvider = signal<BillingProvider | null>(null);
    protected readonly supportRequest = signal(0);
    private actionToast: FdUiToastRef | undefined;
    private readonly awaitingPayment = signal(false);
    private readonly checkoutBlockReason = computed(() => premiumCheckoutBlock(this.overview()));
    protected readonly paymentPending = computed(() => this.awaitingPayment() || isPaymentPending(this.checkoutBlockReason()));
    private readonly accessActivationBusy = computed(
        () =>
            this.checkoutLoadingPlan() !== null ||
            this.trialLoading() ||
            this.checkingPayment() ||
            this.isLoading() ||
            this.openingPaddleTransaction(),
    );
    protected readonly checkoutBlocked = computed(
        () => this.accessActivationBusy() || this.paymentPending() || this.checkoutBlockReason() === 'checkout_pending',
    );
    private readonly errorMessageKey = signal<string | null>(null);
    protected readonly errorMessage = translatedMessage(this.translateService, this.errorMessageKey);
    protected readonly checkoutReturnState = signal<'success' | 'canceled' | null>(null);
    private readonly languageChange = toSignal(this.translateService.onLangChange);
    private readonly now = toSignal(this.isBrowser ? interval(MS_PER_MINUTE).pipe(map(() => Date.now())) : NEVER, {
        initialValue: Date.now(),
    });
    private retry: PremiumRetry = 'overview';
    private activationOwner: string | null = null;
    private overviewRevision = 0;
    protected readonly openingPaddleTransaction = signal(false);
    private openedPaddleTransactionId: string | null = null;

    protected readonly isPremium = computed(() => this.overview()?.isPremium ?? this.authService.isPremium());
    protected readonly availableProviders = computed(() => {
        const overview = this.overview();
        return (
            overview?.availableProviders.filter(
                provider => provider.trim().length > 0 && (!this.telegram.isMiniAppLaunch() || provider.toLowerCase() === 'telegramstars'),
            ) ?? []
        );
    });
    protected readonly checkoutAvailable = computed(() => this.availableProviders().length > 0);
    protected readonly showPlans = computed(() => {
        if (!this.checkoutAvailable() || this.paymentPending() || this.checkoutBlockReason() !== null) {
            return false;
        }
        const vm = this.overviewViewModel();
        if (vm.paymentIssue && vm.showManageBilling) {
            return false;
        }
        return vm.state === 'free' || vm.state === 'expired' || vm.state === 'trial';
    });
    protected readonly priorityDetails = computed(() => {
        const vm = this.overviewViewModel();
        return (
            vm.subscriptionEnded ||
            this.paymentPending() ||
            vm.checkoutBlockReason === 'email_required' ||
            vm.checkoutBlockReason === 'telegram_required'
        );
    });

    protected readonly supportProvider = computed(() => {
        if (this.checkoutBlockReason() === 'telegram_required') {
            return 'telegramstars';
        }
        const options = this.availableProviders();
        const selected = this.showPlans()
            ? options.find(provider => provider === this.selectedProvider())
            : this.overview()?.subscriptionProvider;
        return (selected ?? options[0])?.toLowerCase() ?? null;
    });

    protected readonly currentPeriodEndLabel = computed(() => {
        this.languageChange();
        return this.formatMediumDate(premiumPeriodEnd(this.overview()));
    });
    protected readonly overviewViewModel = computed<PremiumOverviewCardViewModel>(() => {
        const overview = this.overview();
        const filtered = overview === null ? null : { ...overview, availableProviders: this.availableProviders() };
        return buildPremiumOverviewCardViewModel(filtered, this.isPremium(), this.checkoutAvailable(), {
            periodEnd: this.currentPeriodEndLabel(),
            periodStart: this.formatMediumDate(overview?.currentPeriodStartUtc),
            nextBillingAttempt: this.formatMediumDate(overview?.nextBillingAttemptUtc),
            trialDaysLeft: premiumTrialDaysLeft(
                premiumPeriodEnd(overview),
                this.now(),
                overview?.premiumTrialActive === true ? overview.premiumTrialStartUtc : overview?.currentPeriodStartUtc,
            ),
            pendingCheckoutUntil: formatCheckoutDeadline(
                overview?.pendingCheckoutUntilUtc,
                resolveAppLocale(this.translateService.getCurrentLang()),
            ),
        });
    });
    protected readonly planCards = computed<PremiumPlanCardViewModel[]>(() =>
        buildPremiumPlanCards(this.availableProviders(), this.checkoutLoadingPlan()),
    );

    public constructor() {
        if (this.isBrowser) {
            effect(onCleanup => {
                const at = this.refreshAt();
                // Use the existing minute clock for distant dates, then schedule the exact boundary.
                if (at === null || at - this.now() > MS_PER_MINUTE || this.accessActivationBusy()) {
                    return;
                }
                const expiry = timer(Math.max(0, at - Date.now())).subscribe(() => {
                    if (this.refreshAt() === at && !this.accessActivationBusy()) {
                        this.refreshAt.set(null);
                        void this.loadOverviewAsync(false, true);
                    }
                });
                onCleanup(() => {
                    expiry.unsubscribe();
                });
            });
        }
        void this.initializePageAsync();
    }

    protected showSupport(): void {
        this.supportRequest.update(value => value + 1);
    }

    protected onVisibilityChange(): void {
        if (
            this.isBrowser &&
            this.document.visibilityState === 'visible' &&
            this.overview() !== null &&
            !this.accessActivationBusy() &&
            !this.portalLoading()
        ) {
            void this.loadOverviewAsync(false, true);
        }
    }

    private updateOverview(overview: BillingOverview, manualCheck = false): void {
        if (this.awaitingPayment() && paymentWaitEnded(this.checkoutBlockReason(), overview, manualCheck)) {
            this.awaitingPayment.set(false);
        }
        this.accountOverview.set(overview);
        this.refreshAt.set(nextPremiumRefresh(overview, Date.now()));
    }

    protected async startCheckoutAsync(plan: BillingPlan, provider?: BillingProvider): Promise<void> {
        if (!this.isBrowser || this.checkoutBlocked() || !this.showPlans()) {
            return;
        }
        const providers = this.planCards().find(card => card.plan === plan)?.providerOptions ?? [];
        const selectedProvider = providers.find(option => provider === undefined || option.provider === provider);
        if (selectedProvider === undefined) {
            this.showErrorMessage('PREMIUM_PAGE.ERROR_CHECKOUT');
            return;
        }
        await this.openSessionAsync(plan, selectedProvider.provider);
    }

    private async openSessionAsync(plan: BillingPlan, selectedProvider: BillingProvider): Promise<void> {
        this.errorMessageKey.set(null);
        this.retry = { plan, provider: selectedProvider };
        this.checkoutLoadingPlan.set(plan);
        this.clearCheckoutOwner();
        const owner = this.invitations.account();
        const activationOwner = this.checkoutActivationOwner(owner);

        try {
            const session = await this.readBillingResponseAsync(this.billingService.createCheckoutSession(plan, selectedProvider));
            if (this.isPageActive() && owner === this.invitations.account()) {
                if (session.plan !== plan) {
                    await this.loadOverviewAsync();
                    return;
                }
                await this.openCheckoutProviderAsync(session.url, selectedProvider, activationOwner);
            }
        } catch (error) {
            if (this.isPageActive() && owner === this.invitations.account()) {
                this.clearCheckoutOwner();
                const key = this.getErrorKey(error, 'PREMIUM_PAGE.ERROR_CHECKOUT');
                this.showErrorMessage(key, key === 'PREMIUM_PAGE.ERROR_CHECKOUT' ? this.retry : 'overview');
            }
        } finally {
            this.checkoutLoadingPlan.set(null);
        }
    }

    private checkoutActivationOwner(owner: string | null): string | null {
        const overview = this.overview();
        if (overview === null || (overview.isPremium && !overview.premiumTrialActive) || overview.subscriptionStatus === 'active') {
            return null;
        }
        return owner;
    }

    private async openCheckoutProviderAsync(url: string, provider: BillingProvider, activationOwner: string | null): Promise<void> {
        if (url.trim().length === 0) {
            this.showErrorMessage('PREMIUM_PAGE.ERROR_CHECKOUT', this.retry);
            return;
        }

        if (provider.toLowerCase() === 'telegramstars' && this.telegram.isMiniAppLaunch()) {
            await this.handleStarsInvoiceAsync(url, activationOwner);
            return;
        }
        // A redirect can refresh the session before the return page sees the original free or trial plan.
        if (activationOwner !== null) {
            this.storage.setItem('session', PremiumAccessPageComponent.CheckoutOwnerKey, activationOwner);
        }
        this.document.location.href = url;
    }

    private async handleStarsInvoiceAsync(url: string, activationOwner: string | null): Promise<void> {
        const state = await this.telegram.openInvoiceAsync(url);
        if (!this.isPageActive()) {
            return;
        }
        if (state === 'paid' || state === 'pending') {
            await this.verifyCheckoutAsync(activationOwner);
            return;
        }
        // Closing the invoice in the Mini App leaves the server reservation intact.
        const retry = this.retry;
        if (await this.loadOverviewAsync()) {
            if (state === 'cancelled') {
                this.reportCanceledCheckout();
            } else {
                this.showErrorMessage('PREMIUM_PAGE.ERROR_CHECKOUT', retry);
            }
        }
    }

    protected async startCheckoutFromViewAsync(request: PremiumCheckoutRequest): Promise<void> {
        await this.startCheckoutAsync(request.plan, request.provider);
    }

    protected showRenewalPlans(plans: HTMLElement): void {
        plans.focus({ preventScroll: true });
        scrollElementIntoView(plans);
    }

    protected requestTrial(): void {
        if (!this.overviewViewModel().showStartTrial || this.checkoutBlocked()) {
            return;
        }
        const account = this.invitations.account();
        const ref = this.dialogs.open<PremiumTrialDialogComponent, undefined, boolean>(PremiumTrialDialogComponent, { preset: 'confirm' });
        const dispose = this.destroyRef.onDestroy(() => {
            ref.close();
        });
        ref.afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(result => {
                dispose();
                if (result === true && account === this.invitations.account()) {
                    void this.startTrialAsync();
                }
            });
    }

    private async startTrialAsync(): Promise<void> {
        if (this.checkoutBlocked() || !this.overviewViewModel().showStartTrial) {
            return;
        }

        this.errorMessageKey.set(null);
        const owner = this.invitations.account();
        this.trialLoading.set(true);

        try {
            const overview = await this.readBillingResponseAsync(this.billingService.startPremiumTrial());
            if (!this.isPageActive() || owner !== this.invitations.account()) {
                return;
            }
            this.applyBillingChange(overview);
            await this.refreshTrialAsync(owner);
        } catch (error) {
            if (!this.isPageActive() || owner !== this.invitations.account()) {
                return;
            }
            await this.reconcileTrialFailureAsync(error);
        } finally {
            this.trialLoading.set(false);
        }
    }

    private async reconcileTrialFailureAsync(error: unknown): Promise<void> {
        const key = this.getErrorKey(error, 'PREMIUM_PAGE.ERROR_TRIAL');
        if (key === 'PREMIUM_PAGE.ERROR_TRIAL_UNAVAILABLE' || key === 'PREMIUM_PAGE.ERROR_ACTIVE_SUBSCRIPTION') {
            if ((await this.loadOverviewAsync()) && !this.isPremium()) {
                this.toastService.info(this.translateService.instant(key));
            }
            return;
        }
        this.showErrorMessage(key, key === 'PREMIUM_PAGE.ERROR_TRIAL' ? 'trial' : 'overview');
    }

    private async refreshTrialAsync(owner: string | null): Promise<void> {
        if (!(await this.refreshAccountAccessAsync(this.overviewRevision)) || owner !== this.invitations.account()) {
            return;
        }
        if (this.overviewViewModel().state === 'trial') {
            this.toastService.success(this.translateService.instant('PREMIUM_PAGE.BANNERS.TRIAL_STARTED_MESSAGE'));
            this.invitations.afterTrial(owner);
        }
    }

    protected async openPortalAsync(): Promise<void> {
        if (!this.isBrowser || this.portalLoading()) {
            return;
        }

        this.errorMessageKey.set(null);
        this.portalLoading.set(true);
        const owner = this.invitations.account();

        try {
            const session = await this.readBillingResponseAsync(this.billingService.createPortalSession());
            if (!this.isPageActive() || owner !== this.invitations.account()) {
                return;
            }
            if (session.url.trim().length === 0) {
                this.showErrorMessage('PREMIUM_PAGE.ERROR_PORTAL', 'portal');
                return;
            }

            this.document.location.href = session.url;
        } catch (error) {
            this.showErrorMessage(this.getErrorKey(error, 'PREMIUM_PAGE.ERROR_PORTAL'), 'portal');
        } finally {
            this.portalLoading.set(false);
        }
    }

    protected async retryPricesAsync(): Promise<void> {
        const overview = this.overview();
        if (this.pricing.loading() || (overview !== null && this.loadPlanPrices(overview))) {
            return;
        }
        await this.loadOverviewAsync();
    }

    protected async retryAfterErrorAsync(): Promise<void> {
        if (this.accessActivationBusy() || this.portalLoading()) {
            return;
        }
        const retry = this.retry;
        if (retry === 'portal') {
            await this.openPortalAsync();
        } else if (retry === 'status') {
            await this.checkPaymentAsync();
        } else {
            await this.retryAfterRefreshAsync(retry);
        }
    }

    private async retryAfterRefreshAsync(retry: Exclude<PremiumRetry, 'portal' | 'status'>): Promise<void> {
        const owner = this.invitations.account();
        if (!(await this.loadOverviewAsync()) || owner !== this.invitations.account()) {
            return;
        }
        if (retry === 'trial') {
            await this.retryTrialAsync(owner);
        } else if (typeof retry === 'object' && 'transactionId' in retry) {
            if (matchesReservation(retry, this.overview())) {
                await this.resumeCheckoutAsync();
            }
        } else {
            await this.retryCheckoutAsync(retry);
        }
    }

    private async retryTrialAsync(owner: string | null): Promise<void> {
        if (this.overviewViewModel().state === 'trial' && this.overview()?.premiumTrialActive === true) {
            this.invitations.afterTrial(owner);
        } else {
            await this.startTrialAsync();
        }
    }

    private async retryCheckoutAsync(retry: 'overview' | PremiumCheckoutRequest): Promise<void> {
        if (retry === 'overview') {
            await this.handlePaddleTransactionCheckoutAsync();
        } else if (this.overviewViewModel().canResumeCheckout) {
            if (matchesPremiumOrder(this.overview(), retry.plan, retry.provider)) {
                await this.resumeCheckoutAsync();
            }
        } else if (this.showPlans() && !this.checkoutBlocked()) {
            await this.startCheckoutFromViewAsync(retry);
        }
    }

    protected async resumeCheckoutAsync(): Promise<void> {
        if (!this.isBrowser || this.accessActivationBusy() || this.paymentPending() || !this.overviewViewModel().canResumeCheckout) {
            return;
        }
        const until = this.overview()?.pendingCheckoutUntilUtc;
        if (Date.parse(until ?? '') <= Date.now()) {
            await this.checkPaymentAsync();
            return;
        }
        await this.resumeOrderAsync(this.overview()?.paddleTransactionId?.trim());
    }

    private async resumeOrderAsync(transactionId?: string): Promise<void> {
        if (transactionId !== undefined && transactionId.length > 0) {
            await this.handlePaddleTransactionCheckoutAsync(transactionId);
            return;
        }
        for (const provider of this.availableProviders()) {
            if (provider.toLowerCase() === 'telegramstars') {
                await this.openSessionAsync('monthly', provider);
                return;
            }
        }
    }

    protected async checkPaymentAsync(): Promise<void> {
        if (!this.isBrowser || this.accessActivationBusy()) {
            return;
        }
        this.checkingPayment.set(true);
        try {
            await this.loadOverviewAsync(true);
        } finally {
            this.checkingPayment.set(false);
        }
    }

    protected applyBillingChange(overview: BillingOverview): void {
        this.overviewRevision++;
        this.updateOverview(overview);
        this.isLoading.set(false);
        this.awaitingPayment.set(false);
        this.errorMessageKey.set(null);
        this.retry = 'overview';
        if (this.showPlans()) {
            this.loadPlanPrices(overview);
        }
    }

    protected startPremiumTour(force = true): void {
        this.tourService.start(this.localizedTour.build(premiumAccessTour(this.showPlans(), this.supportProvider() === 'telegramstars')), {
            force,
        });
    }

    private formatMediumDate(value: string | null | undefined): string | null {
        return formatPremiumMediumDate(value, resolveAppLocale(this.translateService.getCurrentLang()));
    }

    private async initializePageAsync(): Promise<void> {
        const checked = await this.handleCheckoutReturnStateAsync();
        if (!checked && this.isPageActive()) {
            await this.loadOverviewAsync();
            await this.handlePaddleTransactionCheckoutAsync();
        }
    }

    private async handleCheckoutReturnStateAsync(): Promise<boolean> {
        const checkoutState = this.route.snapshot.queryParamMap.get('checkout');
        const activationOwner = this.consumeCheckoutOwner(checkoutState);
        if (checkoutState === null || !this.isBrowser || checkoutState.length === 0) {
            return false;
        }

        if (checkoutState === 'success') {
            await this.verifyCheckoutAsync(activationOwner);
        } else if (checkoutState === 'canceled') {
            this.reportCanceledCheckout();
        }

        if (this.isPageActive()) {
            await this.router.navigate([], {
                relativeTo: this.route,
                queryParams: {},
                replaceUrl: true,
            });
        }
        return checkoutState === 'success';
    }

    private reportCanceledCheckout(): void {
        this.checkoutReturnState.set('canceled');
        this.toastService.info(this.translateService.instant('PREMIUM_PAGE.BANNERS.CHECKOUT_CANCELED_MESSAGE'));
    }

    private consumeCheckoutOwner(state: string | null): string | null {
        if (!this.isBrowser || (state === null && this.route.snapshot.queryParamMap.has('_ptxn'))) {
            return null;
        }
        const originalOwner = this.storage.getItem('session', PremiumAccessPageComponent.CheckoutOwnerKey);
        this.clearCheckoutOwner();
        const owner = this.invitations.account();
        const activating = originalOwner === null ? !this.authService.isPremium() : originalOwner === owner;
        return activating ? owner : null;
    }

    private clearCheckoutOwner(): void {
        this.storage.removeItem('session', PremiumAccessPageComponent.CheckoutOwnerKey);
    }

    // Startup can open checkout with the configured token after a failed load. Error recovery waits for a successful load and access refresh.
    private async loadOverviewAsync(manualCheck = false, background = false): Promise<boolean> {
        const revision = ++this.overviewRevision;
        this.isLoading.set(true);
        const previous = background ? this.overview() : null;

        let overview: BillingOverview;
        try {
            overview = await this.readBillingResponseAsync(this.billingService.getOverview());
            if (!this.isCurrentOverview(revision)) {
                return false;
            }
            this.reconcileActionError(previous, overview);
            await this.synchronizeOverviewAsync(overview, revision, manualCheck);
        } catch (error) {
            if (this.isCurrentOverview(revision)) {
                this.showErrorMessage(this.getErrorKey(error), this.checkingPayment() ? 'status' : 'overview');
            }
            return false;
        } finally {
            if (revision === this.overviewRevision) {
                this.isLoading.set(false);
            }
        }

        return this.finishOverviewRead(revision, overview, previous);
    }

    private reconcileActionError(previous: BillingOverview | null, overview: BillingOverview): void {
        if (
            previous?.isPremium !== overview.isPremium ||
            premiumCheckoutBlock(previous) !== premiumCheckoutBlock(overview) ||
            previous.canStartPremiumTrial !== overview.canStartPremiumTrial ||
            (typeof this.retry === 'object' && 'transactionId' in this.retry && !matchesReservation(this.retry, overview))
        ) {
            this.clearActionError();
        }
    }

    private finishOverviewRead(revision: number, overview: BillingOverview, previous: BillingOverview | null): boolean {
        const loaded = this.isCurrentOverview(revision) && this.errorMessage() === null;
        if (loaded && this.showPlans() && !this.samePriceConfiguration(previous, overview)) {
            this.loadPlanPrices(overview);
        }
        return loaded;
    }

    private samePriceConfiguration(previous: BillingOverview | null, overview: BillingOverview): boolean {
        return (
            previous !== null &&
            premiumCheckoutBlock(previous) === null &&
            previous.accessState === overview.accessState &&
            previous.isPremium === overview.isPremium &&
            previous.paddleClientToken === overview.paddleClientToken &&
            previous.paddleMonthlyPriceId === overview.paddleMonthlyPriceId &&
            previous.paddleYearlyPriceId === overview.paddleYearlyPriceId &&
            previous.availableProviders.join(',') === overview.availableProviders.join(',')
        );
    }

    private async synchronizeOverviewAsync(overview: BillingOverview, revision: number, manualCheck: boolean): Promise<void> {
        const checkingPurchase = this.paymentPending() || (manualCheck && this.checkoutBlockReason() === 'checkout_pending');
        if (checkingPurchase && hasConfirmedPayment(overview)) {
            await this.confirmPaymentAsync(overview);
            return;
        }
        this.updateOverview(overview, manualCheck);
        if (!this.paymentPending()) {
            this.activationOwner = null;
        }
        if (this.isBrowser && overview.isPremium !== this.authService.isPremium()) {
            await this.refreshAccountAccessAsync(revision);
        }
    }

    private loadPlanPrices(overview: BillingOverview): boolean {
        return this.pricing.loadPrices({ ...overview, availableProviders: this.availableProviders() }, this.resolveCheckoutLocale());
    }

    private isCurrentOverview(revision: number): boolean {
        return this.isPageActive() && revision === this.overviewRevision && this.pageOwner === this.invitations.account();
    }

    private async refreshAccountAccessAsync(revision: number): Promise<boolean> {
        const refreshedSession = await this.readBillingResponseAsync(this.authService.refreshSession()).catch(() => false);
        if (!refreshedSession && this.isCurrentOverview(revision)) {
            this.showErrorMessage('PREMIUM_PAGE.ERROR_ACCESS_REFRESH');
        }
        return refreshedSession && this.isCurrentOverview(revision);
    }

    private async readBillingResponseAsync<T>(response: Observable<T>): Promise<T> {
        return firstValueFrom(response.pipe(takeUntilDestroyed(this.destroyRef)));
    }

    private isPageActive(): boolean {
        return !this.destroyRef.destroyed;
    }

    private async verifyCheckoutAsync(activationOwner: string | null): Promise<void> {
        this.activationOwner = activationOwner;
        this.checkoutReturnState.set(null);
        this.awaitingPayment.set(true);
        this.checkingPayment.set(true);
        const revision = this.overviewRevision;
        try {
            await this.pollCheckoutAsync(revision);
            if (!this.isCurrentOverview(revision)) {
                return;
            }
            // An unconfirmed provider return is only a hint. Keep the status actionable until the server confirms access.
            await this.refreshAccountAccessAsync(revision);
            if (this.isCurrentOverview(revision)) {
                await this.loadOverviewAsync();
            }
        } finally {
            this.checkingPayment.set(false);
        }
    }

    private async pollCheckoutAsync(revision: number): Promise<void> {
        try {
            for (
                let attempt = 0;
                attempt < PremiumAccessPageComponent.CheckoutActivationPollAttempts && this.isCurrentOverview(revision);
                attempt++
            ) {
                const overview = await this.readBillingResponseAsync(this.billingService.getOverview());
                if (!this.isCurrentOverview(revision)) {
                    return;
                }
                if (hasConfirmedPayment(overview)) {
                    await this.confirmPaymentAsync(overview);
                    return;
                }
                this.updateOverview(overview);
                this.isLoading.set(false);

                await this.delayCheckoutActivationPollAsync();
            }
        } catch {
            // An active return screen attempts a final session refresh even if polling fails.
        }
    }

    private async confirmPaymentAsync(overview: BillingOverview): Promise<void> {
        const owner = this.invitations.account();
        this.applyBillingChange(overview);
        const current = this.overviewRevision;
        const refreshed = await this.refreshAccountAccessAsync(current);
        if (!refreshed || owner !== this.invitations.account()) {
            return;
        }
        this.checkoutReturnState.set('success');
        this.toastService.success(this.translateService.instant('PREMIUM_PAGE.BANNERS.CHECKOUT_SUCCESS_MESSAGE'));
        if (owner !== null && this.authService.isPremium() && this.activationOwner === owner) {
            this.invitations.afterPremium(owner);
        }
        this.activationOwner = null;
    }

    private async delayCheckoutActivationPollAsync(): Promise<void> {
        await firstValueFrom(timer(PremiumAccessPageComponent.CheckoutActivationPollDelayMs).pipe(takeUntilDestroyed(this.destroyRef)), {
            defaultValue: undefined,
        });
    }

    private async handlePaddleTransactionCheckoutAsync(resumeId?: string): Promise<void> {
        const transactionId = resumeId ?? this.route.snapshot.queryParamMap.get('_ptxn');
        if (transactionId === null || transactionId.length === 0 || this.skipPaddleTransaction()) {
            return;
        }

        const retry = this.paddleRetry(resumeId);
        this.openingPaddleTransaction.set(true);
        this.clearActionError();
        try {
            const resumed = resumeId !== undefined;
            if (await this.ensurePaddleTransactionOpenAsync(transactionId, retry)) {
                await this.afterPaddleOpenAsync(transactionId, resumed);
            }
        } catch (error) {
            if (this.isPageActive()) {
                this.clearCheckoutOwner();
                this.showErrorMessage(this.getErrorKey(error, 'PREMIUM_PAGE.ERROR_CHECKOUT'), retry);
            }
        } finally {
            this.openingPaddleTransaction.set(false);
        }
    }

    private paddleRetry(resumeId?: string): ResumeOrder | 'overview' {
        return resumeId === undefined ? 'overview' : { transactionId: resumeId, plan: this.overview()?.plan ?? null };
    }

    private skipPaddleTransaction(): boolean {
        return !this.isBrowser || !this.isPageActive() || this.openingPaddleTransaction() || this.paymentPending();
    }

    private async afterPaddleOpenAsync(transactionId: string, resumed: boolean): Promise<void> {
        if (!this.isPageActive()) {
            return;
        }
        this.openedPaddleTransactionId = transactionId;
        if (resumed) {
            const owner = this.checkoutActivationOwner(this.invitations.account());
            if (owner !== null) {
                this.storage.setItem('session', PremiumAccessPageComponent.CheckoutOwnerKey, owner);
            }
            return;
        }
        await this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }

    private resolvePaddleClientToken(): string | null {
        const token = this.overview()?.paddleClientToken?.trim() ?? environment.paddleClientToken?.trim();
        return token !== undefined && token.length > 0 ? token : null;
    }

    private clearActionError(): void {
        this.actionToast?.dismiss();
        this.actionToast = undefined;
        this.errorMessageKey.set(null);
    }

    private showErrorMessage(key: string, retry: PremiumRetry = 'overview'): void {
        if (!this.isPageActive()) {
            return;
        }
        this.retry = retry;
        this.errorMessageKey.set(key);
        if (this.overview() === null || !this.isBrowser) {
            return;
        }
        const owner = this.invitations.account();
        const toast = this.toastService.error(this.translateService.instant(key), {
            key: 'premium-action-error',
            action: this.translateService.instant('PREMIUM_PAGE.RETRY_ACTION'),
        });
        this.actionToast = toast;
        toast
            .onAction()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                if (this.retry === retry && this.errorMessageKey() === key && owner === this.invitations.account()) {
                    void this.retryAfterErrorAsync();
                }
            });
    }

    private async ensurePaddleTransactionOpenAsync(transactionId: string, retry: ResumeOrder | 'overview'): Promise<boolean> {
        if (retry === 'overview' && this.openedPaddleTransactionId === transactionId) {
            return true;
        }

        const paddleClientToken = this.resolvePaddleClientToken();
        if (paddleClientToken === null || !this.canOpenPaddleTransaction(transactionId)) {
            this.clearCheckoutOwner();
            this.showErrorMessage('PREMIUM_PAGE.ERROR_CHECKOUT', retry);
            return false;
        }

        await this.paddleCheckoutService.openTransactionCheckoutAsync(
            transactionId,
            {
                token: paddleClientToken,
                environment: paddleClientToken.startsWith('test_') ? 'sandbox' : 'production',
                locale: this.resolveCheckoutLocale(),
            },
            this.destroyRef,
        );
        return true;
    }

    private canOpenPaddleTransaction(transactionId: string): boolean {
        const overview = this.overview();
        if (this.telegram.isMiniAppLaunch()) {
            return false;
        }
        if (typeof overview?.accessState !== 'string') {
            return true;
        }
        return this.overviewViewModel().canResumeCheckout && overview.paddleTransactionId === transactionId;
    }

    private getErrorKey(error: unknown, fallbackKey = 'PREMIUM_PAGE.ERROR_GENERIC'): string {
        return resolvePremiumErrorMessage(error, fallbackKey);
    }

    private resolveCheckoutLocale(): string {
        return resolveTranslateLanguage(this.translateService);
    }
}

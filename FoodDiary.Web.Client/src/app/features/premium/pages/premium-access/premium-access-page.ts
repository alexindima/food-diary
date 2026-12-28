import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, PLATFORM_ID, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, type Observable, timer } from 'rxjs';

import { environment } from '../../../../../environments/environment';
import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { AuthService } from '../../../../services/auth.service';
import { TelegramWebAppService } from '../../../../shared/auth/telegram-web-app.service';
import { resolveTranslateLanguage } from '../../../../shared/i18n/translate-language.utils';
import { translatedMessage } from '../../../../shared/i18n/translated-message';
import { resolveAppLocale } from '../../../../shared/lib/locale.constants';
import type { BillingOverview, BillingPlan, BillingProvider } from '../../../../shared/models/billing.models';
import { BrowserStorageService } from '../../../../shared/platform/browser-storage.service';
import { WeeklyAnalysisInvitationService } from '../../../../shared/privacy/weekly-analysis-invitation.service';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { scrollElementIntoView } from '../../../../shared/ui/scroll/scroll-element-into-view';
import { PaddleCheckoutService } from '../../lib/paddle-checkout.service';
import { PremiumBillingFacade } from '../../lib/premium-billing.facade';
import { PremiumPlanPricingFacade } from '../../lib/premium-plan-pricing.facade';
import { PremiumAccessBannersComponent } from '../premium-access-sections/access-banners/premium-access-banners';
import { PremiumBenefitsCardComponent } from '../premium-access-sections/benefits-card/premium-benefits-card';
import { PremiumOverviewCardComponent } from '../premium-access-sections/overview-card/premium-overview-card';
import { PremiumPlansCardComponent } from '../premium-access-sections/plans-card/premium-plans-card';
import { PremiumSupportCardComponent } from '../premium-access-sections/support-card/premium-support-card';
import type {
    PremiumCheckoutRequest,
    PremiumOverviewCardViewModel,
    PremiumPlanCardViewModel,
} from './premium-access-lib/premium-access.types';
import { formatPremiumMediumDate } from './premium-access-lib/premium-access-date.utils';
import { resolvePremiumErrorMessage } from './premium-access-lib/premium-access-error.utils';
import { buildPremiumOverviewCardViewModel, buildPremiumPlanCards } from './premium-access-lib/premium-access-view.mapper';
import { PREMIUM_ACCESS_TOUR } from './premium-access-tour';

@Component({
    selector: 'fd-premium-access-page',
    imports: [
        FdPageContainerDirective,
        PageBodyComponent,
        PageHeaderComponent,
        TranslatePipe,
        FdUiHintDirective,
        FdUiButtonComponent,
        PremiumAccessBannersComponent,
        PremiumOverviewCardComponent,
        PremiumPlansCardComponent,
        PremiumBenefitsCardComponent,
        PremiumSupportCardComponent,
    ],
    templateUrl: './premium-access-page.html',
    styleUrl: './premium-access-page.scss',
    providers: [PremiumPlanPricingFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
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
    private readonly destroyRef = inject(DestroyRef);
    private readonly document = inject(DOCUMENT);
    private readonly platformId = inject(PLATFORM_ID);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);

    private readonly isBrowser = isPlatformBrowser(this.platformId);

    protected readonly overview = signal<BillingOverview | null>(null);
    protected readonly isLoading = signal(true);
    protected readonly checkoutLoadingPlan = signal<BillingPlan | null>(null);
    protected readonly portalLoading = signal(false);
    protected readonly trialLoading = signal(false);
    private readonly accessActivationBusy = computed(() => this.checkoutLoadingPlan() !== null || this.trialLoading());
    private readonly errorMessageKey = signal<string | null>(null);
    protected readonly errorMessage = translatedMessage(this.translateService, this.errorMessageKey);
    protected readonly checkoutReturnState = signal<'success' | 'canceled' | null>(null);
    private readonly languageChange = toSignal(this.translateService.onLangChange);
    private overviewRevision = 0;
    private openingPaddleTransaction = false;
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
    private readonly hasOngoingSubscription = computed(() => {
        const overview = this.overview();
        return (
            overview?.manageBillingAvailable === true && overview.subscriptionStatus !== null && overview.subscriptionStatus !== 'canceled'
        );
    });
    protected readonly showPlans = computed(
        () =>
            !this.isLoading() &&
            this.overview() !== null &&
            !this.hasOngoingSubscription() &&
            (!this.isPremium() || this.overview()?.premiumTrialActive === true) &&
            this.checkoutAvailable(),
    );
    protected readonly currentPeriodEndLabel = computed(() => {
        this.languageChange();
        return this.formatMediumDate(this.overview()?.currentPeriodEndUtc);
    });
    protected readonly overviewViewModel = computed<PremiumOverviewCardViewModel>(() =>
        buildPremiumOverviewCardViewModel(this.overview(), this.isPremium(), this.checkoutAvailable(), {
            periodEnd: this.currentPeriodEndLabel(),
            periodStart: this.formatMediumDate(this.overview()?.currentPeriodStartUtc),
            nextBillingAttempt: this.formatMediumDate(this.overview()?.nextBillingAttemptUtc),
        }),
    );
    protected readonly planCards = computed<PremiumPlanCardViewModel[]>(() =>
        buildPremiumPlanCards(this.availableProviders(), this.checkoutLoadingPlan()),
    );

    public constructor() {
        void this.initializePageAsync();
    }

    protected async startCheckoutAsync(plan: BillingPlan, provider?: BillingProvider): Promise<void> {
        if (!this.isBrowser || this.accessActivationBusy()) {
            return;
        }
        const selectedProvider = provider ?? this.availableProviders().at(0);
        if (selectedProvider === undefined || !this.availableProviders().includes(selectedProvider)) {
            this.showErrorMessage('PREMIUM_PAGE.ERROR_CHECKOUT');
            return;
        }

        this.errorMessageKey.set(null);
        this.checkoutLoadingPlan.set(plan);
        this.clearCheckoutOwner();
        const owner = this.invitations.account();
        const activationOwner = this.checkoutActivationOwner(owner);

        try {
            const session = await this.readBillingResponseAsync(this.billingService.createCheckoutSession(plan, selectedProvider));
            if (owner === this.invitations.account()) {
                await this.openCheckoutProviderAsync(session.url, selectedProvider, activationOwner);
            }
        } catch (error) {
            this.clearCheckoutOwner();
            this.showErrorMessage(this.getErrorKey(error, 'PREMIUM_PAGE.ERROR_CHECKOUT'));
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
        if (!this.isPageActive()) {
            return;
        }
        if (url.length === 0) {
            this.showErrorMessage('PREMIUM_PAGE.ERROR_CHECKOUT');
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
            const confirmed = await this.refreshTokenWhenPremiumEntitlementVisibleAsync(activationOwner);
            if (!this.isPageActive()) {
                return;
            }
            this.checkoutReturnState.set(confirmed !== null ? 'success' : null);
            if (confirmed === null) {
                this.toastService.info(this.translateService.instant('PREMIUM_PAGE.STARS.PENDING'));
            }
        } else if (state === 'cancelled') {
            this.checkoutReturnState.set('canceled');
        } else {
            this.errorMessageKey.set('PREMIUM_PAGE.ERROR_CHECKOUT');
        }
    }

    protected async startCheckoutFromViewAsync(request: PremiumCheckoutRequest): Promise<void> {
        await this.startCheckoutAsync(request.plan, request.provider);
    }

    protected showRenewalPlans(plans: HTMLElement): void {
        plans.focus({ preventScroll: true });
        scrollElementIntoView(plans);
    }

    protected async startTrialAsync(): Promise<void> {
        if (this.accessActivationBusy()) {
            return;
        }

        this.errorMessageKey.set(null);
        const owner = this.invitations.account();
        this.trialLoading.set(true);

        try {
            const overview = await this.readBillingResponseAsync(this.billingService.startPremiumTrial());
            if (!this.isPageActive()) {
                return;
            }
            this.applyBillingChange(overview);
            this.loadPlanPrices(overview);
            if (!(await this.refreshAccountAccessAsync(this.overviewRevision)) || !this.isPageActive()) {
                return;
            }
            this.toastService.success(this.translateService.instant('PREMIUM_PAGE.BANNERS.TRIAL_STARTED_MESSAGE'));
            if (overview.premiumTrialActive) {
                this.invitations.afterTrial(owner);
            }
        } catch (error) {
            this.showErrorMessage(this.getErrorKey(error, 'PREMIUM_PAGE.ERROR_TRIAL'));
        } finally {
            this.trialLoading.set(false);
        }
    }

    protected async openPortalAsync(): Promise<void> {
        if (!this.isBrowser || this.portalLoading()) {
            return;
        }

        this.errorMessageKey.set(null);
        this.portalLoading.set(true);

        try {
            const session = await this.readBillingResponseAsync(this.billingService.createPortalSession());
            if (!this.isPageActive()) {
                return;
            }
            if (session.url.length === 0) {
                this.showErrorMessage('PREMIUM_PAGE.ERROR_PORTAL');
                return;
            }

            this.document.location.href = session.url;
        } catch (error) {
            this.showErrorMessage(this.getErrorKey(error, 'PREMIUM_PAGE.ERROR_PORTAL'));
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
        if (this.isLoading() || !(await this.loadOverviewAsync())) {
            return;
        }
        await this.handlePaddleTransactionCheckoutAsync();
    }

    protected applyBillingChange(overview: BillingOverview): void {
        this.overviewRevision++;
        this.overview.set(overview);
        this.isLoading.set(false);
        this.errorMessageKey.set(null);
    }

    protected startPremiumTour(force = true): void {
        this.tourService.start(this.localizedTour.build(PREMIUM_ACCESS_TOUR), { force });
    }

    private formatMediumDate(value: string | null | undefined): string | null {
        return formatPremiumMediumDate(value, resolveAppLocale(this.translateService.getCurrentLang()));
    }

    private async initializePageAsync(): Promise<void> {
        const confirmedOverview = await this.handleCheckoutReturnStateAsync();
        if (!this.isPageActive()) {
            return;
        }
        if (confirmedOverview === null) {
            await this.loadOverviewAsync();
        } else if (this.errorMessage() === null && this.showPlans()) {
            this.loadPlanPrices(confirmedOverview);
        }
        await this.handlePaddleTransactionCheckoutAsync();
    }

    private async handleCheckoutReturnStateAsync(): Promise<BillingOverview | null> {
        const checkoutState = this.route.snapshot.queryParamMap.get('checkout');
        const activationOwner = this.consumeCheckoutOwner(checkoutState);
        if (checkoutState === null || checkoutState.length === 0) {
            return null;
        }

        let confirmedOverview: BillingOverview | null = null;
        if (checkoutState === 'success') {
            this.checkoutReturnState.set('success');
            confirmedOverview = await this.refreshTokenWhenPremiumEntitlementVisibleAsync(activationOwner);
            if (!this.isPageActive()) {
                return null;
            }
            this.toastService.success(this.translateService.instant('PREMIUM_PAGE.BANNERS.CHECKOUT_SUCCESS_MESSAGE'));
        } else if (checkoutState === 'canceled') {
            this.checkoutReturnState.set('canceled');
            this.toastService.info(this.translateService.instant('PREMIUM_PAGE.BANNERS.CHECKOUT_CANCELED_MESSAGE'));
        }

        if (this.isBrowser) {
            await this.router.navigate([], {
                relativeTo: this.route,
                queryParams: {},
                replaceUrl: true,
            });
        }
        return confirmedOverview;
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
    private async loadOverviewAsync(): Promise<boolean> {
        const revision = ++this.overviewRevision;
        this.isLoading.set(true);
        this.errorMessageKey.set(null);

        let overview: BillingOverview;
        try {
            overview = await this.readBillingResponseAsync(this.billingService.getOverview());
            if (!this.isCurrentOverview(revision)) {
                return false;
            }
            this.overview.set(overview);
            if (this.isBrowser && overview.isPremium !== this.authService.isPremium()) {
                await this.refreshAccountAccessAsync(revision);
            }
        } catch (error) {
            if (this.isCurrentOverview(revision)) {
                this.errorMessageKey.set(this.getErrorKey(error));
            }
            return false;
        } finally {
            if (revision === this.overviewRevision) {
                this.isLoading.set(false);
            }
        }

        const loaded = this.isCurrentOverview(revision) && this.errorMessage() === null;
        if (loaded && this.showPlans()) {
            this.loadPlanPrices(overview);
        }
        return loaded;
    }

    private loadPlanPrices(overview: BillingOverview): boolean {
        return this.pricing.loadPrices({ ...overview, availableProviders: this.availableProviders() }, this.resolveCheckoutLocale());
    }

    private isCurrentOverview(revision: number): boolean {
        return this.isPageActive() && revision === this.overviewRevision;
    }

    private async refreshAccountAccessAsync(revision: number): Promise<boolean> {
        const refreshedSession = await firstValueFrom(this.authService.refreshSession());
        if (!refreshedSession && this.isCurrentOverview(revision)) {
            this.errorMessageKey.set('PREMIUM_PAGE.ERROR_ACCESS_REFRESH');
        }
        return refreshedSession;
    }

    private async readBillingResponseAsync<T>(response: Observable<T>): Promise<T> {
        return firstValueFrom(response.pipe(takeUntilDestroyed(this.destroyRef)));
    }

    private isPageActive(): boolean {
        return !this.destroyRef.destroyed;
    }

    private async refreshTokenWhenPremiumEntitlementVisibleAsync(activationOwner: string | null): Promise<BillingOverview | null> {
        const revision = this.overviewRevision;
        try {
            for (
                let attempt = 0;
                attempt < PremiumAccessPageComponent.CheckoutActivationPollAttempts && this.isCurrentOverview(revision);
                attempt++
            ) {
                const overview = await this.readBillingResponseAsync(this.billingService.getOverview());
                if (!this.isCurrentOverview(revision)) {
                    return null;
                }
                if (overview.isPremium && overview.subscriptionStatus === 'active') {
                    this.applyBillingChange(overview);
                    await this.refreshPaidAccessAsync(activationOwner);
                    return overview;
                }
                this.overview.set(overview);

                await this.delayCheckoutActivationPollAsync();
            }
        } catch {
            // An active return screen attempts a final session refresh even if polling fails.
        }

        if (this.isCurrentOverview(revision)) {
            await firstValueFrom(this.authService.refreshSession());
        }
        return null;
    }

    private async refreshPaidAccessAsync(activationOwner: string | null): Promise<void> {
        const current = this.overviewRevision;
        const refreshed = await this.refreshAccountAccessAsync(current);
        if (activationOwner === null || !refreshed || !this.isBrowser) {
            return;
        }
        if (this.authService.isPremium() && this.isCurrentOverview(current) && activationOwner === this.invitations.account()) {
            this.invitations.afterPremium(activationOwner);
        }
    }

    private async delayCheckoutActivationPollAsync(): Promise<void> {
        await firstValueFrom(timer(PremiumAccessPageComponent.CheckoutActivationPollDelayMs).pipe(takeUntilDestroyed(this.destroyRef)), {
            defaultValue: undefined,
        });
    }

    private async handlePaddleTransactionCheckoutAsync(): Promise<void> {
        if (!this.isBrowser || !this.isPageActive() || this.openingPaddleTransaction) {
            return;
        }

        const transactionId = this.route.snapshot.queryParamMap.get('_ptxn');
        if (transactionId === null || transactionId.length === 0) {
            return;
        }

        this.openingPaddleTransaction = true;
        try {
            if (!(await this.ensurePaddleTransactionOpenAsync(transactionId)) || !this.isPageActive()) {
                return;
            }
            this.openedPaddleTransactionId = transactionId;

            await this.router.navigate([], {
                relativeTo: this.route,
                queryParams: {},
                replaceUrl: true,
            });
        } catch (error) {
            if (this.isPageActive()) {
                this.clearCheckoutOwner();
                this.showErrorMessage(this.getErrorKey(error, 'PREMIUM_PAGE.ERROR_CHECKOUT'));
            }
        } finally {
            this.openingPaddleTransaction = false;
        }
    }

    private resolvePaddleClientToken(): string | null {
        const token = this.overview()?.paddleClientToken?.trim() ?? environment.paddleClientToken?.trim();
        return token !== undefined && token.length > 0 ? token : null;
    }

    private showPaddleClientTokenMissingError(): void {
        this.showErrorMessage('PREMIUM_PAGE.ERROR_CHECKOUT');
    }

    private showErrorMessage(key: string): void {
        if (!this.isPageActive()) {
            return;
        }
        this.errorMessageKey.set(key);
        this.toastService.error(this.translateService.instant(key));
    }

    private async ensurePaddleTransactionOpenAsync(transactionId: string): Promise<boolean> {
        if (this.openedPaddleTransactionId === transactionId) {
            return true;
        }

        const paddleClientToken = this.resolvePaddleClientToken();
        if (paddleClientToken === null) {
            this.clearCheckoutOwner();
            this.showPaddleClientTokenMissingError();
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

    private getErrorKey(error: unknown, fallbackKey = 'PREMIUM_PAGE.ERROR_GENERIC'): string {
        return resolvePremiumErrorMessage(error, fallbackKey);
    }

    private resolveCheckoutLocale(): string {
        return resolveTranslateLanguage(this.translateService);
    }
}

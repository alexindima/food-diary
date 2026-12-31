using FoodDiary.Modules.Billing.Application.Models;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Presentation.Responses;

namespace FoodDiary.Modules.Billing.Presentation.Mappings;

public static class BillingHttpResponseMappings {
    extension(BillingCancellationModel model) {
        public CancelSubscriptionHttpResponse ToHttpResponse() =>
            new(model.CancellationId, model.Overview.ToHttpResponse());
    }

    extension(BillingOverviewModel model) {
        public BillingOverviewHttpResponse ToHttpResponse() =>
                new(
                    model.IsPremium,
                    model.SubscriptionStatus,
                    model.Plan,
                    model.SubscriptionProvider,
                    model.CurrentPeriodStartUtc,
                    model.CurrentPeriodEndUtc,
                    model.NextBillingAttemptUtc,
                    model.CancelAtPeriodEnd,
                    model.RenewalEnabled,
                    model.ManageBillingAvailable,
                    model.PremiumTrialStartUtc,
                    model.PremiumTrialEndUtc,
                    model.PremiumTrialActive,
                    model.PremiumTrialUsed,
                    model.CanStartPremiumTrial,
                    model.Provider,
                    model.PaddleClientToken,
                    model.AvailableProviders,
                    model.PaddleMonthlyPriceId,
                    model.PaddleYearlyPriceId,
                    model.CancellationAvailable,
                    model.TelegramStarsPrice,
                    model.AgreementVersion,
                    model.AccessState,
                    model.CheckoutBlockReason,
                    model.PendingCheckoutUntilUtc,
                    model.PaddleTransactionId);
    }

    extension(BillingCheckoutSessionModel model) {
        public CheckoutSessionHttpResponse ToHttpResponse() =>
                new(model.SessionId, model.Url, model.Plan) { ReplayUntilUtc = model.ReplayUntilUtc };
    }

    extension(BillingPortalSessionModel model) {
        public PortalSessionHttpResponse ToHttpResponse() =>
                new(model.Url);
    }
}

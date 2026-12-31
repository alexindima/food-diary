using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Common;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Models;

namespace FoodDiary.Modules.Billing.Application.Services;

// Both the overview and the trial response describe the next action. Checkout still
// validates the agreement and unsettled payments under its own per-user lock.
public sealed class BillingCheckoutAvailability(
    IBillingPublicConfigProvider config,
    IBillingWebhookEventReadRepository inbox,
    IStarsRefundRecoveryReadRepository refunds,
    IBillingSettlementReadRepository settlements) {
    internal sealed record Options(BillingPublicConfigModel Config, string[] Providers, string? BlockReason,
        DateTime? PendingUntilUtc = null, string? PaddleTransactionId = null);

    internal static bool HasConfirmedEmail(UserBillingProfileModel user) =>
        !string.IsNullOrWhiteSpace(user.Email) && user.IsEmailConfirmed;

    internal static bool AwaitingStarsRenewal(string? provider, string? agreement, bool cancelAtPeriodEnd, string? status) =>
        provider is BillingProviderNames.TelegramStars && agreement is not null && !cancelAtPeriodEnd && status is "active" or "past_due";

    internal static DateTime? PendingUntil(string? status, DateTime? changedUtc, DateTime nowUtc) =>
        status is BillingSubscription.PendingCheckoutStatus && changedUtc > nowUtc.Subtract(TelegramStarsInvoiceMetadata.ApprovalWindow)
            ? changedUtc + TelegramStarsInvoiceMetadata.ApprovalWindow
            : null;

    internal async Task<Options> ResolveAsync(UserBillingProfileModel user, BillingSubscriptionOverviewReadModel? subscription,
        DateTime nowUtc, CancellationToken cancellationToken) {
        BillingPublicConfigModel settings = config.GetPublicConfig();
        string[] providers = [.. settings.AvailableProviders.Where(provider =>
            provider is BillingProviderNames.TelegramStars ? user.TelegramUserId > 0 : HasConfirmedEmail(user))];
        if (BillingPremiumAccessPolicy.GrantsPremiumAccess(subscription?.Status, subscription?.CurrentPeriodEndUtc, nowUtc, subscription?.Provider)) {
            return new(settings, providers, "active");
        }
        if (subscription?.Status is "paused") {
            return new(settings, providers, "paused");
        }
        if (subscription is not null && AwaitingStarsRenewal(subscription.Provider, subscription.ExternalSubscriptionId,
                subscription.CancelAtPeriodEnd, subscription.Status)) {
            return new(settings, providers, "renewal_pending");
        }
        if (BillingPremiumRolePolicy.HasEffectiveRole(user.HasPaidPremium, user.PremiumAccessEndsAtUtc, nowUtc) ||
            user.ManualPremiumEndsAtUtc > nowUtc) {
            return new(settings, providers, "active");
        }
        if (subscription is not null && await HasUnsettledPaymentAsync(user, subscription, cancellationToken)) {
            return new(settings, providers, "payment_pending");
        }
        if (PendingUntil(subscription?.Status, subscription?.CheckoutChangedUtc, nowUtc) is { } deadline) {
            string? transactionId = subscription?.Provider is BillingProviderNames.Paddle &&
                providers.Contains(BillingProviderNames.Paddle, StringComparer.Ordinal)
                    ? subscription.PendingPaddleTransactionId : null;
            return new(settings, providers, "checkout_pending", deadline, transactionId);
        }
        if (providers.Length > 0) {
            return new(settings, providers, BlockReason: null);
        }
        if (settings.AvailableProviders.Count == 0) {
            return new(settings, providers, "unavailable");
        }
        return new(settings, providers, settings.AvailableProviders.Any(provider => provider is not BillingProviderNames.TelegramStars)
            ? "email_required" : "telegram_required");
    }

    private async Task<bool> HasUnsettledPaymentAsync(UserBillingProfileModel user,
        BillingSubscriptionOverviewReadModel subscription, CancellationToken cancellationToken) =>
        subscription.Provider switch {
            BillingProviderNames.Stripe or BillingProviderNames.Paddle =>
                await inbox.HasPendingActivationAsync(subscription.Provider, subscription.ExternalCustomerId, cancellationToken),
            BillingProviderNames.TelegramStars =>
                (subscription.Status is BillingSubscription.PendingCheckoutStatus && subscription.ExternalSubscriptionId is not null) ||
                await refunds.HasUnresolvedRefundAsync(user.UserId, TelegramStarsBillingState.RefundCancellationPending, cancellationToken),
            BillingProviderNames.YooKassa => await settlements.HasUnsettledPaymentAsync(user.UserId, cancellationToken),
            _ => false,
        };
}

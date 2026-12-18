using System.Globalization;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Models;

namespace FoodDiary.Modules.Billing.Application.Services;

internal static class BillingRenewalSettlement {
    private const string InaccessiblePrefix = "billing-renewal-skipped-inaccessible-user:";

    // The ledger keeps the provider's status. A terminal payment cannot authorize a new
    // collection for a closed account. Known pending IDs still need their next GET.
    public static void ApplyAccountState(BillingSubscription subscription, UserBillingProfileModel? owner,
        string paymentStatus, DateTime settledAtUtc) {
        if (owner is { IsActive: true, IsDeleted: false } || paymentStatus is "pending" or "past_due") {
            return;
        }
        Close(subscription, settledAtUtc);
    }

    public static void Close(BillingSubscription subscription, DateTime closedAtUtc) {
        string eventId = string.Create(CultureInfo.InvariantCulture, $"{InaccessiblePrefix}{subscription.Id:N}:{closedAtUtc:yyyyMMddHHmmss}");
        subscription.MarkRenewalSkippedForInaccessibleUser(eventId, closedAtUtc,
            """{"reason":"Renewal stopped because the account was inaccessible."}""");
    }

    // The same charge can be confirmed again after the owner has restored their account.
    public static bool AlreadyClosedForPayment(BillingSubscription subscription, string? paymentId) =>
        subscription is { Provider: BillingProviderNames.YooKassa, Status: "canceled" } &&
        subscription.LastWebhookEventId?.StartsWith(InaccessiblePrefix, StringComparison.Ordinal) == true &&
        !string.IsNullOrEmpty(paymentId) && string.Equals(subscription.ExternalSubscriptionId, paymentId, StringComparison.Ordinal);
}

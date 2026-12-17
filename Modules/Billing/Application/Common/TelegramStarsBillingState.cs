using System.Text.Json;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Domain.Entities;

namespace FoodDiary.Modules.Billing.Application.Common;

internal static class TelegramStarsBillingState {
    internal const string RefundCancellationPending = "{\"starsRefundCancellationPending\":true}";

    internal static async Task<bool> HasConfirmedFirstChargeAsync(
        BillingSubscription subscription, IBillingPaymentReadRepository payments, CancellationToken cancellationToken) {
        if (subscription.ExternalPaymentMethodId is not { } charge) {
            return false;
        }
        BillingPayment? payment = await payments.GetByExternalPaymentIdAsync(subscription.Provider, charge, cancellationToken);
        return subscription.IsFirstStarsCharge(payment);
    }

    internal static bool IsRefundCancellationPending(string? metadata) {
        if (metadata is null) {
            return false;
        }
        // jsonb normalizes whitespace on a database round trip.
        using var value = JsonDocument.Parse(metadata);
        return value.RootElement.ValueKind == JsonValueKind.Object &&
            value.RootElement.TryGetProperty("starsRefundCancellationPending", out JsonElement pending) &&
            pending.ValueKind == JsonValueKind.True;
    }
}

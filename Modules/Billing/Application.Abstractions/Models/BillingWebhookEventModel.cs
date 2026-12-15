namespace FoodDiary.Modules.Billing.Application.Abstractions.Models;

public sealed record BillingWebhookEventModel(
    string EventId,
    string EventType,
    string ExternalCustomerId,
    string? ExternalSubscriptionId,
    string? ExternalPaymentMethodId,
    string? ExternalPriceId,
    string? Plan,
    string Status,
    DateTime? CurrentPeriodStartUtc,
    DateTime? CurrentPeriodEndUtc,
    bool CancelAtPeriodEnd,
    DateTime? CanceledAtUtc,
    DateTime? TrialStartUtc,
    DateTime? TrialEndUtc,
    decimal? Amount,
    string? Currency,
    string? ProviderMetadataJson,
    Guid? UserId,
    DateTime? OccurredAtUtc = null,
    string? ExternalPaymentId = null,
    string? RelatedTransactionId = null,
    string? FinancialAction = null,
    int? Quantity = null,
    bool UpdatesSubscription = true,
    decimal? Tax = null,
    decimal? Fee = null,
    decimal? Earnings = null,
    string? PayoutCurrency = null,
    decimal? PayoutEarnings = null,
    bool IsAuthoritativeSnapshot = false,
    bool IsRenewal = false) {
    // A payment can arrive before the first subscription event. Record the payment's own
    // identity in both inbox and immediate processing so it cannot claim the agreement.
    public string? GetExternalObjectId() => ExternalPaymentId ?? ExternalSubscriptionId ?? ExternalPaymentMethodId;
}

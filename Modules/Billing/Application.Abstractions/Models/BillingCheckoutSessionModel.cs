namespace FoodDiary.Modules.Billing.Application.Abstractions.Models;

public sealed record BillingCheckoutSessionModel(
    string SessionId,
    string Url,
    string CustomerId,
    string PriceId,
    string Plan,
    decimal? Amount = null,
    string? Currency = null,
    int? SubscriptionPeriodSeconds = null) {
    public DateTimeOffset? ReplayUntilUtc { get; init; }
}

namespace FoodDiary.Modules.Billing.Domain.Contracts;

public readonly record struct BillingPremiumAccessFacts {
    public required string? Status { get; init; }
    public required bool IsTelegramStars { get; init; }
    public required bool HasCurrentPeriod { get; init; }
}

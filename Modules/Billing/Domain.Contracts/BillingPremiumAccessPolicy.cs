using System.Linq.Expressions;

namespace FoodDiary.Modules.Billing.Domain.Contracts;

public static class BillingPremiumAccessPolicy {
    // The same predicate runs against normalized provider values in memory and in SQL.
    public static Expression<Func<BillingPremiumAccessFacts, bool>> GrantsAccess { get; } = facts =>
        facts.Status == "trialing" || facts.Status == "past_due" || (facts.Status == "active" && facts.IsTelegramStars)
            ? facts.HasCurrentPeriod
            : facts.Status == "active";

    private static readonly Func<BillingPremiumAccessFacts, bool> Evaluate = GrantsAccess.Compile();

    public static bool GrantsPremiumAccess(string? status, DateTime? currentPeriodEndUtc, DateTime nowUtc, string? provider = null) =>
        Evaluate(Normalize(status, provider, currentPeriodEndUtc > nowUtc));

    public static DateTime? GetRoleEndUtc(string? status, DateTime? currentPeriodEndUtc, string? provider) {
        // A role expires with the period only if ending that period removes access.
        BillingPremiumAccessFacts current = Normalize(status, provider, hasCurrentPeriod: true);
        return Evaluate(current) && !Evaluate(current with { HasCurrentPeriod = false }) ? currentPeriodEndUtc : null;
    }

    private static BillingPremiumAccessFacts Normalize(string? status, string? provider, bool hasCurrentPeriod) =>
        new() {
            Status = status?.Trim().ToLowerInvariant(),
            IsTelegramStars = string.Equals(provider, BillingProviderNames.TelegramStars, StringComparison.OrdinalIgnoreCase),
            HasCurrentPeriod = hasCurrentPeriod,
        };
}

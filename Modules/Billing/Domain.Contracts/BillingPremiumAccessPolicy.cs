namespace FoodDiary.Modules.Billing.Domain.Contracts;

public static class BillingPremiumAccessPolicy {
    public static bool GrantsPremiumAccess(string? status, DateTime? currentPeriodEndUtc, DateTime nowUtc, string? provider = null) {
        string? normalized = status?.Trim().ToLowerInvariant();
        return RequiresPeriodEnd(normalized, provider) ? currentPeriodEndUtc > nowUtc : normalized is "active";
    }

    public static DateTime? GetRoleEndUtc(string? status, DateTime? currentPeriodEndUtc, string? provider) =>
        RequiresPeriodEnd(status?.Trim().ToLowerInvariant(), provider) ? currentPeriodEndUtc : null;

    private static bool RequiresPeriodEnd(string? normalizedStatus, string? provider) =>
        normalizedStatus is "trialing" or "past_due" ||
        (normalizedStatus is "active" && string.Equals(provider, BillingProviderNames.TelegramStars, StringComparison.OrdinalIgnoreCase));
}

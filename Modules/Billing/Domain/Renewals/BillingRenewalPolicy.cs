using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using FoodDiary.Modules.Billing.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Billing.Domain.Renewals;

public static class BillingRenewalPolicy {
    // Leave an hour for delivery and clock skew inside YooKassa's 24-hour idempotence window.
    private static readonly TimeSpan ReplayWindow = TimeSpan.FromHours(23);
    private static readonly TimeSpan CollectionWindow = TimeSpan.FromDays(3);
    public const int MaximumKeyLength = 64;

    public static bool CanCharge(DateTime? periodEndUtc, DateTime? startedAtUtc, DateTime nowUtc) =>
        periodEndUtc is { } end && nowUtc >= end && nowUtc - end < CollectionWindow &&
        (startedAtUtc is not { } start || (nowUtc >= start && nowUtc - start < ReplayWindow));

    public static string AttemptKey(BillingSubscriptionId subscriptionId, DateTime? periodEndUtc, string? plan,
        string? declinedPaymentId = null) {
        string period = periodEndUtc?.ToUniversalTime().ToString("yyyyMMddHHmmss", CultureInfo.InvariantCulture) ?? "initial";
        string basis = $"billing-renewal:{subscriptionId.Value:N}:{period}:{plan}";
        // Keep the existing key format for attempts following a confirmed decline.
        string attempt = declinedPaymentId is null ? basis : $"{basis}:after:{declinedPaymentId}";
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(attempt)));
    }

    public static DateTime? PaidPeriodStart(DateTime? anchorUtc, DateTime? capturedAtUtc) =>
        anchorUtc is { } anchor && capturedAtUtc is { } paid && paid - anchor >= CollectionWindow
            ? paid
            : anchorUtc;
}

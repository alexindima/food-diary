using FoodDiary.Modules.Billing.Domain.Contracts;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Billing.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Billing.Domain.ValueObjects;

namespace FoodDiary.Modules.Billing.Domain.Entities;

public sealed class BillingPayment : Entity<Guid> {
    public const string PaddleCheckoutOrigin = """{"origin":"checkout"}""";
    public BillingPaymentId TypedId => new(Id);
    private const int JsonMaxLength = 65536;
    private const int ProviderMaxLength = 32;
    private const int ExternalIdMaxLength = 255;
    private const int PlanMaxLength = 32;
    private const int StatusMaxLength = 64;
    private const int KindMaxLength = 32;

    public UserId UserId { get; private set; }
    public Guid? BillingSubscriptionId { get; private set; }
    public BillingSubscriptionId? SubscriptionReference =>
        BillingSubscriptionId is { } id ? new BillingSubscriptionId(id) : null;
    public string Provider { get; private set; } = string.Empty;
    public string ExternalPaymentId { get; private set; } = string.Empty;
    public string? ExternalCustomerId { get; private set; }
    public string? ExternalSubscriptionId { get; private set; }
    public string? ExternalPaymentMethodId { get; private set; }
    public string? ExternalPriceId { get; private set; }
    public string? Plan { get; private set; }
    public string Status { get; private set; } = string.Empty;
    public string Kind { get; private set; } = string.Empty;
    public decimal? Amount { get; private set; }
    public string? Currency { get; private set; }
    public decimal? Tax { get; private set; }
    public decimal? Fee { get; private set; }
    public decimal? Earnings { get; private set; }
    public string? PayoutCurrency { get; private set; }
    public decimal? PayoutEarnings { get; private set; }
    public DateTime? OccurredAtUtc { get; private set; }
    public DateTime? CurrentPeriodStartUtc { get; private set; }
    public DateTime? CurrentPeriodEndUtc { get; private set; }
    public string? WebhookEventId { get; private set; }
    public string? ProviderMetadataJson { get; private set; }

    private BillingPayment() {
    }

    public static BillingPayment CreateWithFinancials(
        UserId userId, BillingSubscriptionId? billingSubscriptionId, string provider, string externalPaymentId,
        string? externalCustomerId, string? externalSubscriptionId, string? externalPaymentMethodId, string? externalPriceId,
        string? plan, string status, string kind, BillingPaymentFinancials financials,
        DateTime? currentPeriodStartUtc, DateTime? currentPeriodEndUtc, string? webhookEventId, string? providerMetadataJson,
        DateTime? occurredAtUtc = null) {
        ArgumentNullException.ThrowIfNull(financials);
        return Create(userId, billingSubscriptionId?.Value, provider, externalPaymentId, externalCustomerId,
            externalSubscriptionId, externalPaymentMethodId, externalPriceId, plan, status, kind,
            financials.Transaction.Amount?.Value, financials.Transaction.Currency?.Value,
            currentPeriodStartUtc, currentPeriodEndUtc, webhookEventId, providerMetadataJson,
            financials.Tax?.Value, financials.Fee?.Value, financials.Earnings?.Value,
            financials.Payout.Currency?.Value, financials.Payout.Amount?.Value, occurredAtUtc);
    }

    public static string StarsRefundId(string charge) =>
        "refund:" + Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(charge)));

    // A refund may arrive without its payment. Its occurrence time, amount and event identity
    // remain those of the refund when the confirmed charge supplies the missing period.
    public void CompleteStarsRefundPeriod(BillingPayment charge, DateTime changedAtUtc) {
        ArgumentNullException.ThrowIfNull(charge);
        if (Provider is not BillingProviderNames.TelegramStars || Kind is not BillingPaymentKinds.Refund ||
            CurrentPeriodEndUtc is not null || charge.Provider is not BillingProviderNames.TelegramStars ||
            charge.Kind is not (BillingPaymentKinds.Transaction or BillingPaymentKinds.Renewal) ||
            charge.CurrentPeriodStartUtc is null || charge.CurrentPeriodEndUtc is null ||
            charge.UserId != UserId || charge.BillingSubscriptionId != BillingSubscriptionId ||
            !string.Equals(charge.ExternalCustomerId, ExternalCustomerId, StringComparison.Ordinal) ||
            ExternalSubscriptionId is null || !string.Equals(charge.ExternalSubscriptionId, ExternalSubscriptionId, StringComparison.Ordinal) ||
            !string.Equals(StarsRefundId(charge.ExternalPaymentId), ExternalPaymentId, StringComparison.Ordinal)) {
            throw new InvalidOperationException("A pending Stars refund requires its matching invoice and charge.");
        }
        DateTime changedAt = NormalizeRequiredUtc(changedAtUtc, nameof(changedAtUtc));
        CurrentPeriodStartUtc = charge.CurrentPeriodStartUtc;
        CurrentPeriodEndUtc = charge.CurrentPeriodEndUtc;
        SetModified(changedAt);
    }

    public void UpdateStarsInvoiceMetadata(string metadata, DateTime changedAtUtc) {
        if (Provider is not BillingProviderNames.TelegramStars || Kind is not BillingPaymentKinds.Checkout) {
            throw new InvalidOperationException("Only a Telegram Stars invoice can track subscription updates.");
        }
        ArgumentException.ThrowIfNullOrWhiteSpace(metadata);
        ProviderMetadataJson = DomainGuard.OptionalJson(metadata, JsonMaxLength, nameof(metadata));
        SetModified(changedAtUtc);
    }

    public bool ApplyProviderObservation(
        BillingSubscriptionId? billingSubscriptionId, string? externalCustomerId, string? externalSubscriptionId,
        string? externalPaymentMethodId, string? externalPriceId, string? plan, string status, string kind,
        BillingPaymentFinancials financials, DateTime? currentPeriodStartUtc, DateTime? currentPeriodEndUtc,
        string? webhookEventId, string? providerMetadataJson, DateTime? occurredAtUtc = null) {
        ArgumentNullException.ThrowIfNull(financials);
        if (!AcceptsObservation(NormalizeRequired(status, StatusMaxLength, nameof(status)),
                NormalizeOptionalUtc(occurredAtUtc, nameof(occurredAtUtc)))) {
            return false;
        }

        ApplyProviderResult(billingSubscriptionId?.Value, externalCustomerId, externalSubscriptionId,
            externalPaymentMethodId, externalPriceId, plan, status, kind,
            financials.Transaction.Amount?.Value, financials.Transaction.Currency?.Value,
            currentPeriodStartUtc, currentPeriodEndUtc, webhookEventId, providerMetadataJson,
            financials.Tax?.Value, financials.Fee?.Value, financials.Earnings?.Value,
            financials.Payout.Currency?.Value, financials.Payout.Amount?.Value, occurredAtUtc);
        return true;
    }

    private bool AcceptsObservation(string nextStatus, DateTime? observedAtUtc) {
        if (OccurredAtUtc is { } recorded && (observedAtUtc is null || observedAtUtc < recorded)) {
            return false;
        }

        // Providers may timestamp several transitions identically. A paid transaction cannot go
        // back to checkout, even with a later delivery. Refunds and adjustments use their own IDs.
        if (Status is "paid" or "completed" or "active" or "canceled" or "refunded" &&
            nextStatus is BillingSubscription.PendingCheckoutStatus or "draft" or "ready" or "billed" or "pending" or "past_due") {
            return false;
        }
        if (Status is "completed" && nextStatus is "paid") {
            return false;
        }
        return OccurredAtUtc is null || observedAtUtc > OccurredAtUtc || Status switch {
            BillingSubscription.PendingCheckoutStatus or "draft" or "ready" or "billed" or "pending" or "past_due" =>
                nextStatus is "active" or "paid" or "completed" or "canceled",
            "paid" => nextStatus is "completed",
            "pending_approval" => nextStatus is "approved" or "rejected",
            _ => false,
        };
    }

    public static BillingPayment Create(
        UserId userId,
        Guid? billingSubscriptionId,
        string provider,
        string externalPaymentId,
        string? externalCustomerId,
        string? externalSubscriptionId,
        string? externalPaymentMethodId,
        string? externalPriceId,
        string? plan,
        string status,
        string kind,
        decimal? amount,
        string? currency,
        DateTime? currentPeriodStartUtc,
        DateTime? currentPeriodEndUtc,
        string? webhookEventId,
        string? providerMetadataJson,
        decimal? tax = null,
        decimal? fee = null,
        decimal? earnings = null,
        string? payoutCurrency = null,
        decimal? payoutEarnings = null,
        DateTime? occurredAtUtc = null) {
        if (userId == UserId.Empty) {
            throw new ArgumentException("UserId is required.", nameof(userId));
        }

        if (billingSubscriptionId == Guid.Empty) {
            throw new ArgumentException("Billing subscription id cannot be empty.", nameof(billingSubscriptionId));
        }

        DateTime? normalizedPeriodStart = NormalizeOptionalUtc(currentPeriodStartUtc, nameof(currentPeriodStartUtc));
        DateTime? normalizedPeriodEnd = NormalizeOptionalUtc(currentPeriodEndUtc, nameof(currentPeriodEndUtc));
        EnsureChronologicalRange(normalizedPeriodStart, normalizedPeriodEnd, nameof(currentPeriodStartUtc));

        var payment = new BillingPayment {
            Id = Guid.NewGuid(),
            UserId = userId,
            BillingSubscriptionId = billingSubscriptionId,
            Provider = NormalizeProvider(provider),
            ExternalPaymentId = NormalizeRequired(externalPaymentId, ExternalIdMaxLength, nameof(externalPaymentId)),
            ExternalCustomerId = NormalizeOptional(externalCustomerId, ExternalIdMaxLength, nameof(externalCustomerId)),
            ExternalSubscriptionId = NormalizeOptional(externalSubscriptionId, ExternalIdMaxLength, nameof(externalSubscriptionId)),
            ExternalPaymentMethodId = NormalizeOptional(externalPaymentMethodId, ExternalIdMaxLength, nameof(externalPaymentMethodId)),
            ExternalPriceId = NormalizeOptional(externalPriceId, ExternalIdMaxLength, nameof(externalPriceId)),
            Plan = NormalizeOptional(plan, PlanMaxLength, nameof(plan)),
            Status = NormalizeRequired(status, StatusMaxLength, nameof(status)),
            Kind = NormalizeRequired(kind, KindMaxLength, nameof(kind)),
            Amount = BillingDomainGuard.OptionalNumeric19Scale3(amount, nameof(amount)),
            Currency = BillingDomainGuard.OptionalCurrencyCode(currency, nameof(currency)),
            Tax = BillingDomainGuard.OptionalNumeric19Scale3(tax, nameof(tax)),
            Fee = BillingDomainGuard.OptionalNumeric19Scale3(fee, nameof(fee)),
            Earnings = BillingDomainGuard.OptionalNumeric19Scale3(earnings, nameof(earnings)),
            PayoutCurrency = BillingDomainGuard.OptionalCurrencyCode(payoutCurrency, nameof(payoutCurrency)),
            PayoutEarnings = BillingDomainGuard.OptionalNumeric19Scale3(payoutEarnings, nameof(payoutEarnings)),
            OccurredAtUtc = NormalizeOptionalUtc(occurredAtUtc, nameof(occurredAtUtc)),
            CurrentPeriodStartUtc = normalizedPeriodStart,
            CurrentPeriodEndUtc = normalizedPeriodEnd,
            WebhookEventId = NormalizeOptional(webhookEventId, ExternalIdMaxLength, nameof(webhookEventId)),
            ProviderMetadataJson = DomainGuard.OptionalJson(providerMetadataJson, JsonMaxLength, nameof(providerMetadataJson)),
        };
        payment.SetCreated();
        return payment;
    }

    public void ApplyProviderResult(
        Guid? billingSubscriptionId,
        string? externalCustomerId,
        string? externalSubscriptionId,
        string? externalPaymentMethodId,
        string? externalPriceId,
        string? plan,
        string status,
        string kind,
        decimal? amount,
        string? currency,
        DateTime? currentPeriodStartUtc,
        DateTime? currentPeriodEndUtc,
        string? webhookEventId,
        string? providerMetadataJson,
        decimal? tax = null,
        decimal? fee = null,
        decimal? earnings = null,
        string? payoutCurrency = null,
        decimal? payoutEarnings = null,
        DateTime? occurredAtUtc = null) {
        if (billingSubscriptionId == Guid.Empty) {
            throw new ArgumentException("Billing subscription id cannot be empty.", nameof(billingSubscriptionId));
        }

        Guid? normalizedBillingSubscriptionId = billingSubscriptionId ?? BillingSubscriptionId;
        string? normalizedCustomerId = NormalizeOptional(externalCustomerId, ExternalIdMaxLength, nameof(externalCustomerId)) ?? ExternalCustomerId;
        string? normalizedSubscriptionId = NormalizeOptional(externalSubscriptionId, ExternalIdMaxLength, nameof(externalSubscriptionId)) ?? ExternalSubscriptionId;
        string? normalizedPaymentMethodId = NormalizeOptional(externalPaymentMethodId, ExternalIdMaxLength, nameof(externalPaymentMethodId)) ?? ExternalPaymentMethodId;
        string? normalizedPriceId = NormalizeOptional(externalPriceId, ExternalIdMaxLength, nameof(externalPriceId)) ?? ExternalPriceId;
        string? normalizedPlan = NormalizeOptional(plan, PlanMaxLength, nameof(plan)) ?? Plan;
        string normalizedStatus = NormalizeRequired(status, StatusMaxLength, nameof(status));
        string normalizedKind = NormalizeRequired(kind, KindMaxLength, nameof(kind));
        BillingPaymentAmounts normalizedAmounts = NormalizeAmounts(amount, tax, fee, earnings, payoutEarnings);
        string? normalizedCurrency = BillingDomainGuard.OptionalCurrencyCode(currency, nameof(currency)) ?? Currency;
        string? normalizedPayoutCurrency = BillingDomainGuard.OptionalCurrencyCode(payoutCurrency, nameof(payoutCurrency)) ?? PayoutCurrency;
        DateTime? normalizedOccurredAt = NormalizeOptionalUtc(occurredAtUtc, nameof(occurredAtUtc)) ?? OccurredAtUtc;
        DateTime? normalizedPeriodStart = NormalizeOptionalUtc(currentPeriodStartUtc, nameof(currentPeriodStartUtc)) ?? CurrentPeriodStartUtc;
        DateTime? normalizedPeriodEnd = NormalizeOptionalUtc(currentPeriodEndUtc, nameof(currentPeriodEndUtc)) ?? CurrentPeriodEndUtc;
        EnsureChronologicalRange(normalizedPeriodStart, normalizedPeriodEnd, nameof(currentPeriodStartUtc));
        string? normalizedWebhookEventId = NormalizeOptional(webhookEventId, ExternalIdMaxLength, nameof(webhookEventId)) ?? WebhookEventId;
        string? normalizedMetadata = DomainGuard.OptionalJson(providerMetadataJson, JsonMaxLength, nameof(providerMetadataJson)) ?? ProviderMetadataJson;
        if (Provider is BillingProviderNames.Paddle && Kind is BillingPaymentKinds.Checkout &&
            normalizedKind is BillingPaymentKinds.Transaction && normalizedMetadata is null) {
            // The transaction shares the checkout ID and may predate assignment of the agreement ID.
            normalizedMetadata = PaddleCheckoutOrigin;
        }

        BillingSubscriptionId = normalizedBillingSubscriptionId;
        ExternalCustomerId = normalizedCustomerId;
        ExternalSubscriptionId = normalizedSubscriptionId;
        ExternalPaymentMethodId = normalizedPaymentMethodId;
        ExternalPriceId = normalizedPriceId;
        Plan = normalizedPlan;
        Status = normalizedStatus;
        Kind = normalizedKind;
        Amount = normalizedAmounts.Amount;
        Currency = normalizedCurrency;
        Tax = normalizedAmounts.Tax;
        Fee = normalizedAmounts.Fee;
        Earnings = normalizedAmounts.Earnings;
        PayoutCurrency = normalizedPayoutCurrency;
        PayoutEarnings = normalizedAmounts.PayoutEarnings;
        OccurredAtUtc = normalizedOccurredAt;
        CurrentPeriodStartUtc = normalizedPeriodStart;
        CurrentPeriodEndUtc = normalizedPeriodEnd;
        WebhookEventId = normalizedWebhookEventId;
        ProviderMetadataJson = normalizedMetadata;
        SetModified();
    }

    private BillingPaymentAmounts NormalizeAmounts(
        decimal? amount,
        decimal? tax,
        decimal? fee,
        decimal? earnings,
        decimal? payoutEarnings) => new(
            BillingDomainGuard.OptionalNumeric19Scale3(amount, nameof(amount)) ?? Amount,
            BillingDomainGuard.OptionalNumeric19Scale3(tax, nameof(tax)) ?? Tax,
            BillingDomainGuard.OptionalNumeric19Scale3(fee, nameof(fee)) ?? Fee,
            BillingDomainGuard.OptionalNumeric19Scale3(earnings, nameof(earnings)) ?? Earnings,
            BillingDomainGuard.OptionalNumeric19Scale3(payoutEarnings, nameof(payoutEarnings)) ?? PayoutEarnings);

    private readonly record struct BillingPaymentAmounts(
        decimal? Amount,
        decimal? Tax,
        decimal? Fee,
        decimal? Earnings,
        decimal? PayoutEarnings) {
        public readonly decimal? Amount = Amount;
        public readonly decimal? Tax = Tax;
        public readonly decimal? Fee = Fee;
        public readonly decimal? Earnings = Earnings;
        public readonly decimal? PayoutEarnings = PayoutEarnings;
    }

    private static string NormalizeProvider(string provider) {
        string normalized = NormalizeRequired(provider, ProviderMaxLength, nameof(provider));
        if (string.Equals(normalized, BillingProviderNames.TelegramStars, StringComparison.OrdinalIgnoreCase)) {
            return BillingProviderNames.TelegramStars;
        }
        if (!BillingProviderNames.IsSupported(normalized)) {
            throw new ArgumentException("Unsupported billing provider.", nameof(provider));
        }

        if (string.Equals(normalized, BillingProviderNames.Paddle, StringComparison.OrdinalIgnoreCase)) {
            return BillingProviderNames.Paddle;
        }

        if (string.Equals(normalized, BillingProviderNames.YooKassa, StringComparison.OrdinalIgnoreCase)) {
            return BillingProviderNames.YooKassa;
        }

        return BillingProviderNames.Stripe;
    }

    private static string NormalizeRequired(string value, int maxLength, string paramName) {
        string normalized = string.IsNullOrWhiteSpace(value)
            ? throw new ArgumentException("Value is required.", paramName)
            : value.Trim();
        return normalized.Length > maxLength
            ? throw new ArgumentOutOfRangeException(paramName, string.Create(CultureInfo.InvariantCulture, $"Value must be at most {maxLength} characters."))
            : normalized;
    }

    private static string? NormalizeOptional(string? value) {
        return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    }

    private static string? NormalizeOptional(string? value, int maxLength, string paramName) {
        string? normalized = NormalizeOptional(value);
        return normalized?.Length > maxLength
            ? throw new ArgumentOutOfRangeException(paramName, string.Create(CultureInfo.InvariantCulture, $"Value must be at most {maxLength} characters."))
            : normalized;
    }

    private static DateTime NormalizeRequiredUtc(DateTime value, string paramName) {
        return value.Kind == DateTimeKind.Unspecified ? throw new ArgumentOutOfRangeException(paramName, "UTC timestamp kind must be specified.") : value.ToUniversalTime();
    }

    private static DateTime? NormalizeOptionalUtc(DateTime? value, string paramName) {
        return value.HasValue
            ? NormalizeRequiredUtc(value.Value, paramName)
            : null;
    }

    private static void EnsureChronologicalRange(DateTime? start, DateTime? end, string paramName) {
        if (start.HasValue && end.HasValue && start > end) {
            throw new ArgumentException("Start timestamp cannot be after end timestamp.", paramName);
        }
    }
}

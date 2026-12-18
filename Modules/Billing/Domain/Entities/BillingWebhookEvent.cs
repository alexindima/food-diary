using FoodDiary.Modules.Billing.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Billing.Domain.Contracts;
using System.Globalization;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Billing.Domain.Enums;
using System.Collections.Frozen;

namespace FoodDiary.Modules.Billing.Domain.Entities;

public sealed class BillingWebhookEvent : Entity<Guid> {
    public BillingWebhookEventId TypedId => new(Id);
    private const int JsonMaxLength = 65536;
    public const int MaximumAttempts = 10;
    public const string ReceivedStatus = "received";
    public const string ProcessedStatus = "processed";
    public const string FailedStatus = "failed";
    public const string ActivationConflictCode = "Billing.ActivationConflict";
    private static readonly FrozenDictionary<BillingWebhookProcessingState, string> ProcessingStatusCodes =
        new Dictionary<BillingWebhookProcessingState, string> {
            [BillingWebhookProcessingState.Received] = ReceivedStatus,
            [BillingWebhookProcessingState.Failed] = FailedStatus,
            [BillingWebhookProcessingState.Processed] = ProcessedStatus,
        }.ToFrozenDictionary();
    private const int ProviderMaxLength = 32;
    private const int EventIdMaxLength = 255;
    private const int EventTypeMaxLength = 128;
    private const int ExternalObjectIdMaxLength = 255;

    public string Provider { get; private set; } = string.Empty;
    public string EventId { get; private set; } = string.Empty;
    public string EventType { get; private set; } = string.Empty;
    public string? ExternalObjectId { get; private set; }
    public string Status { get; private set; } = string.Empty;
    public BillingWebhookProcessingState ProcessingState => Status switch {
        ReceivedStatus => BillingWebhookProcessingState.Received,
        FailedStatus => BillingWebhookProcessingState.Failed,
        ProcessedStatus => BillingWebhookProcessingState.Processed,
        _ => BillingWebhookProcessingState.Unrecognized,
    };
    public DateTime ReceivedAtUtc { get; private set; }
    public DateTime? ProcessedAtUtc { get; private set; }
    public int AttemptCount { get; private set; }
    public DateTime? NextAttemptAtUtc { get; private set; }
    public string? PayloadJson { get; private set; }
    public string? ParsedEventJson { get; private set; }
    public string? ErrorMessage { get; private set; }

    private BillingWebhookEvent() {
    }

    public static BillingWebhookEvent CreateReceived(
        string provider,
        string eventId,
        string eventType,
        string? externalObjectId,
        DateTime receivedAtUtc,
        string payloadJson,
        string parsedEventJson) {
        DateTime normalizedReceivedAtUtc = NormalizeRequiredUtc(receivedAtUtc, nameof(receivedAtUtc));
        var webhookEvent = new BillingWebhookEvent {
            Id = Guid.NewGuid(),
            Provider = NormalizeProvider(provider),
            EventId = NormalizeRequired(eventId, EventIdMaxLength, nameof(eventId)),
            EventType = NormalizeRequired(eventType, EventTypeMaxLength, nameof(eventType)),
            ExternalObjectId = NormalizeOptional(externalObjectId, ExternalObjectIdMaxLength, nameof(externalObjectId)),
            ReceivedAtUtc = normalizedReceivedAtUtc,
            PayloadJson = DomainGuard.OptionalJson(payloadJson, JsonMaxLength, nameof(payloadJson)),
            ParsedEventJson = DomainGuard.OptionalJson(parsedEventJson, JsonMaxLength, nameof(parsedEventJson)),
        };
        webhookEvent.SetProcessingState(BillingWebhookProcessingState.Received);
        webhookEvent.SetCreated(normalizedReceivedAtUtc);
        return webhookEvent;
    }

    public static BillingWebhookEvent CreateProcessed(
        string provider,
        string eventId,
        string eventType,
        string? externalObjectId,
        DateTime processedAtUtc,
        string? payloadJson) {
        var webhookEvent = new BillingWebhookEvent {
            Id = Guid.NewGuid(),
            Provider = NormalizeProvider(provider),
            EventId = NormalizeRequired(eventId, EventIdMaxLength, nameof(eventId)),
            EventType = NormalizeRequired(eventType, EventTypeMaxLength, nameof(eventType)),
            ExternalObjectId = NormalizeOptional(externalObjectId, ExternalObjectIdMaxLength, nameof(externalObjectId)),
            ReceivedAtUtc = NormalizeRequiredUtc(processedAtUtc, nameof(processedAtUtc)),
            ProcessedAtUtc = NormalizeRequiredUtc(processedAtUtc, nameof(processedAtUtc)),
            PayloadJson = DomainGuard.OptionalJson(payloadJson, JsonMaxLength, nameof(payloadJson)),
        };
        webhookEvent.SetProcessingState(BillingWebhookProcessingState.Processed);
        webhookEvent.PayloadJson = null;
        webhookEvent.SetCreated(webhookEvent.ReceivedAtUtc);
        return webhookEvent;
    }

    public static BillingWebhookEvent CreateQuarantined(
        string provider, string eventId, string eventType, string? externalObjectId, DateTime receivedAtUtc, string parsedEventJson, string reason) {
        // Non-retryable observations go straight to the existing exhausted inbox. No automatic
        // attempt is appropriate, but the bounded envelope must survive for manual reconciliation.
        BillingWebhookEvent item = CreateReceived(provider, eventId, eventType, externalObjectId, receivedAtUtc, "{}", parsedEventJson);
        item.SetProcessingState(BillingWebhookProcessingState.Failed);
        item.AttemptCount = MaximumAttempts;
        item.ErrorMessage = NormalizeError(reason);
        return item;
    }

    public void ResolveQuarantine(DateTime processedAtUtc, string receiptKey) {
        if (ProcessingState != BillingWebhookProcessingState.Failed || (AttemptCount != MaximumAttempts && !HasActivationConflict())) {
            throw new InvalidOperationException("Only an exhausted receipt can be reconciled.");
        }
        string key = NormalizeRequired(receiptKey, ExternalObjectIdMaxLength, nameof(receiptKey));
        if (HasActivationConflict() && !string.Equals(key, ExternalObjectId, StringComparison.Ordinal)) {
            throw new InvalidOperationException("An activation must be reconciled against its original agreement.");
        }
        CompleteProcessing(processedAtUtc);
        ExternalObjectId = key;
    }

    public void QuarantineActivation(DateTime detectedAtUtc, string? agreementId) {
        if (Provider is not (BillingProviderNames.Stripe or BillingProviderNames.Paddle) ||
            string.IsNullOrWhiteSpace(agreementId) || !string.Equals(ExternalObjectId, agreementId, StringComparison.Ordinal) ||
            ParsedEventJson is null || !CanProcessAt(detectedAtUtc)) {
            throw new InvalidOperationException("Only a pending agreement can be quarantined.");
        }
        MarkFailed(detectedAtUtc, ActivationConflictCode);
        AttemptCount = MaximumAttempts;
        NextAttemptAtUtc = null;
    }

    public void MarkProcessed(DateTime processedAtUtc) {
        if (HasActivationConflict()) {
            throw new InvalidOperationException("Reconcile the exhausted receipt against its original agreement first.");
        }
        CompleteProcessing(processedAtUtc);
    }

    private void CompleteProcessing(DateTime processedAtUtc) {
        if (ProcessingState == BillingWebhookProcessingState.Processed) {
            return;
        }

        DateTime normalizedProcessedAt = NormalizeTransitionTimestamp(processedAtUtc, nameof(processedAtUtc));
        PayloadJson = null;
        ParsedEventJson = null;
        SetProcessingState(BillingWebhookProcessingState.Processed);
        ProcessedAtUtc = normalizedProcessedAt;
        ErrorMessage = null;
        NextAttemptAtUtc = null;
        SetModified(ProcessedAtUtc.Value);
    }

    private bool HasActivationConflict() =>
        ProcessingState == BillingWebhookProcessingState.Failed && ErrorMessage is ActivationConflictCode;

    public bool CanProcessAt(DateTime nowUtc) =>
        ProcessingState is BillingWebhookProcessingState.Received or BillingWebhookProcessingState.Failed &&
        !HasActivationConflict() && AttemptCount < MaximumAttempts &&
        (NextAttemptAtUtc is null || NextAttemptAtUtc <= nowUtc);

    public void MarkFailed(DateTime failedAtUtc, string errorMessage) {
        if (HasActivationConflict()) {
            throw new InvalidOperationException("An unresolved agreement cannot be rescheduled.");
        }
        if (ProcessingState == BillingWebhookProcessingState.Processed) {
            throw new InvalidOperationException("A processed webhook event cannot be marked as failed.");
        }

        DateTime normalizedFailedAtUtc = NormalizeTransitionTimestamp(failedAtUtc, nameof(failedAtUtc));
        string normalizedError = NormalizeError(errorMessage);
        int nextAttemptCount = AttemptCount == int.MaxValue ? int.MaxValue : AttemptCount + 1;
        int delayMinutes = Math.Min(60, 1 << Math.Min(nextAttemptCount - 1, 6));
        DateTime nextAttemptAtUtc = AddMinutesSaturated(normalizedFailedAtUtc, delayMinutes);

        AttemptCount = nextAttemptCount;
        SetProcessingState(BillingWebhookProcessingState.Failed);
        ErrorMessage = normalizedError;
        NextAttemptAtUtc = nextAttemptCount < MaximumAttempts ? nextAttemptAtUtc : null;
        SetModified(normalizedFailedAtUtc);
    }

    private void SetProcessingState(BillingWebhookProcessingState state) {
        Status = ProcessingStatusCodes[state];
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

    private static string NormalizeError(string errorMessage) {
        string normalized = string.IsNullOrWhiteSpace(errorMessage)
            ? throw new ArgumentException("Value is required.", nameof(errorMessage))
            : errorMessage.Trim();
        return normalized.Length <= 1024 ? normalized : normalized[..1024];
    }

    private static DateTime NormalizeRequiredUtc(DateTime value, string paramName) {
        return value.Kind == DateTimeKind.Unspecified ? throw new ArgumentOutOfRangeException(paramName, "UTC timestamp kind must be specified.") : value.ToUniversalTime();
    }

    private DateTime NormalizeTransitionTimestamp(DateTime value, string paramName) {
        DateTime normalized = NormalizeRequiredUtc(value, paramName);
        DateTime earliestAllowed = ModifiedOnUtc ?? ReceivedAtUtc;
        return normalized < earliestAllowed
            ? throw new ArgumentOutOfRangeException(paramName, "Transition timestamp cannot be earlier than the previous webhook event timestamp.")
            : normalized;
    }

    private static DateTime AddMinutesSaturated(DateTime value, int minutes) {
        DateTime latestBase = DateTime.MaxValue.AddMinutes(-minutes);
        return value > latestBase
            ? DateTime.SpecifyKind(DateTime.MaxValue, DateTimeKind.Utc)
            : value.AddMinutes(minutes);
    }
}

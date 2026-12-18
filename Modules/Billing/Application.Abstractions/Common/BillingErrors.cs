using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Billing.Application.Abstractions.Common;

public static class BillingErrors {
    public static Error TelegramUpdateQuarantined => new(
        "Billing.TelegramUpdateQuarantined", "Telegram update saved for reconciliation.", Kind: ErrorKind.Validation);

    public static Error TelegramNotLinked => new("Billing.TelegramNotLinked", "Link Telegram before paying with Stars.", Kind: ErrorKind.Conflict);
    public static Error CancellationUnavailable => new("Billing.CancellationUnavailable", "Subscription cancellation is unavailable or its state has changed. Refresh and try again.", Kind: ErrorKind.Conflict);
    public static Error CancellationNotFound => new("Billing.CancellationNotFound", "Cancellation was not found.", Kind: ErrorKind.NotFound);
    public static Error InvalidCancellationFeedback => new("Billing.InvalidCancellationFeedback", "Cancellation feedback is invalid.", Kind: ErrorKind.Validation);

    public static Error WebhookProcessingFailed => new(
        "Billing.WebhookProcessingFailed",
        "Stored webhook processing failed.",
        Kind: ErrorKind.ExternalFailure);

    public static Error ActivationConflict => new(
        BillingWebhookEvent.ActivationConflictCode, "The agreement conflicts with another checkout. Reconcile the activation.", Kind: ErrorKind.Conflict);

    public static Error InvalidPlan => new(
        "Billing.InvalidPlan",
        "Billing plan is invalid.",
        Kind: ErrorKind.Validation);

    public static Error InvalidProvider(string provider) => new(
        "Billing.InvalidProvider",
        $"'{provider}' is not a valid billing provider.",
        Kind: ErrorKind.Validation);

    public static Error ProviderNotConfigured(string provider) => new(
        "Billing.ProviderNotConfigured",
        $"Billing provider '{provider}' is not configured.",
        Kind: ErrorKind.ExternalFailure);

    public static Error ProviderOperationFailed(string provider, string reason) => new(
        "Billing.ProviderOperationFailed",
        $"Billing provider '{provider}' request failed: {reason}",
        Kind: ErrorKind.ExternalFailure);

    public static Error SubscriptionAlreadyActive => new(
        "Billing.SubscriptionAlreadyActive",
        "Premium subscription is already active for the current user.",
        Kind: ErrorKind.Conflict);

    public static Error CheckoutAlreadyInProgress => new(
        "Billing.CheckoutAlreadyInProgress",
        "A billing checkout is already in progress for the current user.",
        Kind: ErrorKind.Conflict);

    public static Error TrialAlreadyUsed => new(
        "Billing.TrialAlreadyUsed",
        "Premium trial has already been used for the current user.",
        Kind: ErrorKind.Conflict);

    public static Error TrialUnavailable => new(
        "Billing.TrialUnavailable",
        "The Premium trial is only available before the first subscription.",
        Kind: ErrorKind.Conflict);

    public static Error CustomerPortalUnavailable => new(
        "Billing.CustomerPortalUnavailable",
        "Billing management is not available for the current user.",
        Kind: ErrorKind.NotFound);

    public static Error WebhookValidationFailed(string reason) => new(
        "Billing.WebhookValidationFailed",
        reason,
        Kind: ErrorKind.Validation);
}

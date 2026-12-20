using FoodDiary.Modules.Billing.Domain.Renewals;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfileIncludingDeleted;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Billing.Application.Common;
using FoodDiary.Modules.Billing.Domain.Contracts;
using System.Text.Json;

namespace FoodDiary.Modules.Billing.Application.Commands.ProcessBillingWebhook;

public sealed class BillingWebhookContextResolver(
    IBillingSubscriptionWriteRepository billingSubscriptionRepository,
    ISender billingUserContextService,
    IBillingPaymentWriteRepository? billingPaymentRepository = null) {
    public async Task<string> GetSerializationKeyAsync(string provider, BillingWebhookEventModel webhookEvent, CancellationToken cancellationToken) {
        BillingSubscription? subscription = await ResolveSubscriptionAsync(provider, webhookEvent, cancellationToken);
        BillingPayment? relatedPayment = await ResolveRelatedPaymentAsync(provider, webhookEvent.RelatedTransactionId, cancellationToken);
        Guid? userId = subscription?.UserId.Value;
        if (userId is null) {
            if (string.Equals(provider, BillingProviderNames.Paddle, StringComparison.OrdinalIgnoreCase)) {
                BillingPayment? payment = await ResolveRelatedPaymentAsync(provider,
                    webhookEvent.ExternalPaymentId ?? webhookEvent.ExternalSubscriptionId, cancellationToken);
                userId = payment?.UserId.Value ?? relatedPayment?.UserId.Value;
            } else {
                userId = webhookEvent.UserId is { } metadataUserId && metadataUserId != Guid.Empty
                    ? metadataUserId : relatedPayment?.UserId.Value;
            }
        }
        return userId is { } id && id != Guid.Empty
            ? BillingOperationLockKeys.ForUser(id)
            : $"billing-webhook:{provider.Trim().ToLowerInvariant()}:{webhookEvent.EventId}";
    }

    public async Task<Result<BillingWebhookProcessingContext?>> ResolveAsync(
        string provider,
        BillingWebhookEventModel webhookEvent,
        IBillingWebhookEventWriteRepository events,
        CancellationToken cancellationToken) {
        BillingSubscription? subscription = await ResolveSubscriptionAsync(
            provider,
            webhookEvent,
            cancellationToken);
        BillingPayment? payment = await ResolveRelatedPaymentAsync(provider,
            webhookEvent.ExternalPaymentId ?? webhookEvent.ExternalSubscriptionId, cancellationToken);
        BillingPayment? relatedPayment = await ResolveRelatedPaymentAsync(provider, webhookEvent.RelatedTransactionId, cancellationToken);
        if (string.Equals(provider, BillingProviderNames.Paddle, StringComparison.OrdinalIgnoreCase)) {
            BillingPayment? savedPayment = payment ?? relatedPayment;
            if (subscription is null && (savedPayment is null ||
                (!string.IsNullOrWhiteSpace(webhookEvent.ExternalCustomerId) &&
                 !string.Equals(savedPayment.ExternalCustomerId, webhookEvent.ExternalCustomerId, StringComparison.Ordinal)))) {
                return Result.Failure<BillingWebhookProcessingContext?>(
                    BillingErrors.WebhookValidationFailed("Paddle webhook has no saved customer or payment binding."));
            }
            // Paddle custom_data is writable by checkout clients. Only persisted provider bindings identify the owner.
            webhookEvent = webhookEvent with { UserId = subscription?.UserId.Value ?? savedPayment!.UserId.Value };
        }
        webhookEvent = NormalizeRenewal(provider, webhookEvent, subscription, payment);
        if (subscription is null && webhookEvent.UserId is { } ownerId && ownerId != Guid.Empty) {
            // A late notification from the previous provider still belongs to this user's payment history.
            subscription = await billingSubscriptionRepository.GetByUserIdAsync(new UserId(ownerId), cancellationToken);
        }
        bool shouldUpdateSubscription = webhookEvent.UpdatesSubscription &&
            !IsUnrelatedCheckoutCancellation(subscription, provider, webhookEvent) &&
            (subscription is null || await CanApplyAgreementSnapshotAsync(subscription, provider, webhookEvent, events, cancellationToken));
        if (webhookEvent.UpdatesSubscription &&
            subscription is not null &&
            string.Equals(subscription.LastWebhookEventId, webhookEvent.EventId, StringComparison.Ordinal)) {
            shouldUpdateSubscription = false;
        }

        if (webhookEvent.UpdatesSubscription &&
            subscription?.LastWebhookOccurredAtUtc is { } lastOccurredAtUtc &&
            (webhookEvent.OccurredAtUtc is not { } occurredAtUtc ||
             occurredAtUtc < lastOccurredAtUtc ||
             (occurredAtUtc == lastOccurredAtUtc && (!webhookEvent.IsAuthoritativeSnapshot ||
                 (webhookEvent.IsRenewal && !string.Equals(subscription.ExternalSubscriptionId,
                     webhookEvent.ExternalSubscriptionId, StringComparison.Ordinal)))))) {
            shouldUpdateSubscription = false;
        }

        if (shouldUpdateSubscription &&
            subscription is { Status: BillingSubscription.PendingCheckoutStatus, Provider: BillingProviderNames.Stripe or BillingProviderNames.Paddle } &&
            !string.Equals(subscription.Plan, webhookEvent.Plan, StringComparison.Ordinal)) {
            // The new checkout can commit before the first notification of a different agreement arrives.
            // Preserve a fresh activation for reconciliation without assigning it to the wrong plan.
            if (webhookEvent is {
                Status: "active" or "trialing", Amount: null, Plan: { Length: > 0 } plan,
                ExternalSubscriptionId: { Length: > 0 } agreementId,
            } &&
                billingPaymentRepository is not null &&
                await billingPaymentRepository.HasActivationEvidenceAsync(subscription.UserId, subscription.TypedId, provider,
                    subscription.ExternalCustomerId, plan, agreementId, subscription.LastSyncedAtUtc, cancellationToken)) {
                return Result.Failure<BillingWebhookProcessingContext?>(BillingErrors.ActivationConflict);
            }
            shouldUpdateSubscription = false;
        }

        if (webhookEvent.UpdatesSubscription && !shouldUpdateSubscription && !webhookEvent.Amount.HasValue) {
            return Result.Success<BillingWebhookProcessingContext?>(value: null);
        }

        UserBillingProfileModel? user = await ResolveUserAsync(
            subscription,
            webhookEvent.UserId,
            relatedPayment?.UserId,
            cancellationToken);
        return user is null
            ? Result.Failure<BillingWebhookProcessingContext?>(
                BillingErrors.WebhookValidationFailed("Webhook user could not be resolved."))
            : Result.Success<BillingWebhookProcessingContext?>(new BillingWebhookProcessingContext(subscription, user, shouldUpdateSubscription, webhookEvent));
    }

    private static bool IsUnrelatedCheckoutCancellation(
        BillingSubscription? subscription, string provider, BillingWebhookEventModel observation) {
        if (!string.Equals(provider, BillingProviderNames.YooKassa, StringComparison.OrdinalIgnoreCase) ||
            observation is not { EventType: "payment.canceled", IsRenewal: false, Status: "canceled", FinancialAction: null }) {
            return false;
        }

        // Each checkout has its own payment ID. Record its failure in the ledger without
        // advancing the subscription clock past a delayed success from another checkout.
        return subscription is null || subscription.Status is BillingSubscription.PendingCheckoutStatus ||
            string.IsNullOrWhiteSpace(subscription.ExternalSubscriptionId) ||
            !string.Equals(subscription.ExternalSubscriptionId, observation.ExternalPaymentId ?? observation.ExternalSubscriptionId, StringComparison.Ordinal);
    }

    private static async Task<bool> CanApplyAgreementSnapshotAsync(
        BillingSubscription current, string provider, BillingWebhookEventModel observation,
        IBillingWebhookEventWriteRepository events, CancellationToken cancellationToken) {
        if (!string.Equals(current.Provider, provider, StringComparison.OrdinalIgnoreCase)) {
            return false;
        }
        if (observation.IsRenewal && BillingRenewalSettlement.AlreadyClosedForPayment(current, observation.ExternalSubscriptionId)) {
            return false;
        }
        // Paddle and Stripe identify a durable agreement. YooKassa uses a new payment ID on every renewal.
        if (current.Provider is not (BillingProviderNames.Paddle or BillingProviderNames.Stripe)) {
            return true;
        }
        if (string.IsNullOrWhiteSpace(observation.ExternalSubscriptionId) ||
            !string.Equals(current.ExternalCustomerId, observation.ExternalCustomerId, StringComparison.Ordinal)) {
            return false;
        }
        bool sameAgreement = string.Equals(current.ExternalSubscriptionId, observation.ExternalSubscriptionId, StringComparison.Ordinal);
        if (current.Status is not BillingSubscription.PendingCheckoutStatus) {
            // Stripe snapshots are authoritative at receipt, not necessarily on inbox replay.
            // A canceled agreement cannot resume. A scheduled cancellation can still be undone.
            if (current.Provider is BillingProviderNames.Stripe && current.Status is "canceled" && observation.Status is not "canceled") {
                return false;
            }
            return sameAgreement;
        }

        // A same-provider checkout retains the previous ID. Its events must not consume the new reservation.
        if (sameAgreement) {
            return false;
        }

        // A provider switch clears the snapshot, but returning to the same customer can revive
        // events for its old agreements. In that case use the local checkout time as the history cutoff.
        DateTime historyThroughUtc = current.LastSyncedAtUtc ?? current.ModifiedOnUtc ?? current.CreatedOnUtc;
        return !await events.WasProcessedForAgreementAsync(
            current.Provider, observation.ExternalSubscriptionId, historyThroughUtc, cancellationToken);
    }

    private static BillingWebhookEventModel NormalizeRenewal(string provider, BillingWebhookEventModel webhookEvent,
        BillingSubscription? subscription, BillingPayment? payment) {
        if (!webhookEvent.IsRenewal && !string.Equals(payment?.Kind, BillingPaymentKinds.Renewal, StringComparison.Ordinal) &&
            !IsLegacyQueuedRenewal(provider, webhookEvent.ProviderMetadataJson)) {
            return webhookEvent;
        }
        if (!string.Equals(webhookEvent.Status, "active", StringComparison.Ordinal)) {
            // A declined attempt has an occurrence timestamp, but does not purchase a new subscription period.
            return webhookEvent with { IsRenewal = true, CurrentPeriodStartUtc = null, CurrentPeriodEndUtc = null };
        }

        // Older inbox payloads used the capture date as the period and had no typed renewal marker.
        DateTime? start = webhookEvent.IsRenewal ? webhookEvent.CurrentPeriodStartUtc : null;
        DateTime? end = webhookEvent.IsRenewal ? webhookEvent.CurrentPeriodEndUtc : null;
        if (payment is { Status: "active", CurrentPeriodStartUtc: not null, CurrentPeriodEndUtc: not null }) {
            start = payment.CurrentPeriodStartUtc;
            end = payment.CurrentPeriodEndUtc;
        } else if (subscription is { Status: "active" } &&
            string.Equals(subscription.ExternalSubscriptionId, webhookEvent.ExternalSubscriptionId, StringComparison.Ordinal)) {
            start = subscription.CurrentPeriodStartUtc;
            end = subscription.CurrentPeriodEndUtc;
        } else {
            // Compatibility with payments created before renewal_period_start metadata was introduced.
            bool currentPayment = subscription?.LastWebhookOccurredAtUtc is not { } lastOccurred ||
                webhookEvent.OccurredAtUtc > lastOccurred ||
                (webhookEvent.OccurredAtUtc == lastOccurred && string.Equals(subscription.ExternalSubscriptionId,
                    webhookEvent.ExternalSubscriptionId, StringComparison.Ordinal));
            DateTime? anchor = start ?? payment?.CurrentPeriodEndUtc ??
                (currentPayment ? subscription?.CurrentPeriodEndUtc : null) ?? webhookEvent.OccurredAtUtc;
            DateTime? paidStart = BillingRenewalPolicy.PaidPeriodStart(anchor, webhookEvent.OccurredAtUtc);
            if (start is null || start != paidStart) {
                start = paidStart;
                end = webhookEvent.Plan switch {
                    "monthly" => start?.AddMonths(1),
                    "yearly" => start?.AddYears(1),
                    _ => null,
                };
            }
        }
        return webhookEvent with { IsRenewal = true, CurrentPeriodStartUtc = start, CurrentPeriodEndUtc = end };
    }

    private static bool IsLegacyQueuedRenewal(string provider, string? metadataJson) {
        if (!string.Equals(provider, BillingProviderNames.YooKassa, StringComparison.OrdinalIgnoreCase) || metadataJson is null) {
            return false;
        }
        try {
            using var document = JsonDocument.Parse(metadataJson);
            return document.RootElement.ValueKind == JsonValueKind.Object &&
                document.RootElement.TryGetProperty("metadata", out JsonElement metadata) && metadata.ValueKind == JsonValueKind.Object &&
                metadata.TryGetProperty("renewal", out JsonElement renewal) && renewal.ValueKind == JsonValueKind.String &&
                string.Equals(renewal.GetString(), "true", StringComparison.OrdinalIgnoreCase);
        } catch (JsonException) {
            return false;
        }
    }

    internal async Task<BillingSubscription?> ResolveSubscriptionAsync(
        string provider,
        BillingWebhookEventModel webhookEvent,
        CancellationToken cancellationToken) {
        if (!string.IsNullOrWhiteSpace(webhookEvent.ExternalSubscriptionId)) {
            BillingSubscription? bySubscription = await billingSubscriptionRepository.GetByExternalSubscriptionIdAsync(
                provider,
                webhookEvent.ExternalSubscriptionId,
                cancellationToken);
            if (bySubscription is not null) {
                return bySubscription;
            }
        }

        if (string.IsNullOrWhiteSpace(webhookEvent.ExternalPaymentMethodId)) {
            return string.IsNullOrWhiteSpace(webhookEvent.ExternalCustomerId)
                ? null
                : await billingSubscriptionRepository.GetByExternalCustomerIdAsync(
                    provider,
                    webhookEvent.ExternalCustomerId,
                    cancellationToken);
        }

        BillingSubscription? byPaymentMethod = await billingSubscriptionRepository.GetByExternalPaymentMethodIdAsync(
            provider,
            webhookEvent.ExternalPaymentMethodId,
            cancellationToken);
        return byPaymentMethod ?? (string.IsNullOrWhiteSpace(webhookEvent.ExternalCustomerId)
            ? null
            : await billingSubscriptionRepository.GetByExternalCustomerIdAsync(
                provider,
                webhookEvent.ExternalCustomerId,
                cancellationToken));
    }

    private Task<BillingPayment?> ResolveRelatedPaymentAsync(
        string provider,
        string? relatedTransactionId,
        CancellationToken cancellationToken) {
        return billingPaymentRepository is null || string.IsNullOrWhiteSpace(relatedTransactionId)
            ? Task.FromResult<BillingPayment?>(null)
            : billingPaymentRepository.GetByExternalPaymentIdAsync(provider, relatedTransactionId, cancellationToken);
    }

    private async Task<UserBillingProfileModel?> ResolveUserAsync(
        BillingSubscription? subscription,
        Guid? webhookUserId,
        UserId? relatedPaymentUserId,
        CancellationToken cancellationToken) {
        if (subscription is not null) {
            return await billingUserContextService.Send(new GetUserBillingProfileIncludingDeletedQuery(UserId: subscription.UserId), cancellationToken);
        }

        if (webhookUserId.HasValue && webhookUserId.Value != Guid.Empty) {
            return await billingUserContextService.Send(new GetUserBillingProfileIncludingDeletedQuery(UserId: new UserId(webhookUserId.Value)), cancellationToken);
        }

        return relatedPaymentUserId is null || relatedPaymentUserId == UserId.Empty
            ? null
            : await billingUserContextService.Send(new GetUserBillingProfileIncludingDeletedQuery(UserId: relatedPaymentUserId.Value), cancellationToken);
    }
}

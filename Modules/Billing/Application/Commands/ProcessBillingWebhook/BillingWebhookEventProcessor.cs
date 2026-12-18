using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using System.Text.Json;

namespace FoodDiary.Modules.Billing.Application.Commands.ProcessBillingWebhook;

public sealed class BillingWebhookEventProcessor(
    IBillingWebhookEventWriteRepository billingWebhookEventRepository,
    IBillingTransactionRunner billingTransactionRunner,
    BillingWebhookContextResolver billingWebhookContextResolver,
    BillingWebhookSubscriptionWriter billingWebhookSubscriptionWriter,
    BillingWebhookPaymentRecorder billingWebhookPaymentRecorder,
    BillingWebhookPremiumRoleSyncer billingWebhookPremiumRoleSyncer,
    TimeProvider timeProvider,
    BillingCancellationRecorder cancellationRecorder,
    IStripeSubscriptionReader? stripeSubscriptions = null) {
    internal Task<string> GetSerializationKeyAsync(string provider, BillingWebhookEventModel observation, CancellationToken cancellationToken) =>
        billingWebhookContextResolver.GetSerializationKeyAsync(provider, observation, cancellationToken);

    public async Task<Result> ProcessAsync(
        string provider,
        string payload,
        BillingWebhookEventModel webhookEvent,
        BillingWebhookEvent? inboxEvent,
        CancellationToken cancellationToken) {
        var processingResult = Result.Success();
        string serializationKey = await GetSerializationKeyAsync(provider, webhookEvent, cancellationToken);
        // A stored snapshot was current at ingress only. Opaque event IDs cannot order ties.
        BillingWebhookEventModel received = webhookEvent;
        bool checkStripe = inboxEvent is not null && provider is BillingProviderNames.Stripe &&
            received is { UpdatesSubscription: true, IsAuthoritativeSnapshot: true, OccurredAtUtc: not null, Status: not "canceled" };
        AgreementVersion? refreshedFrom = null;
        if (checkStripe) {
            BillingSubscription? before = await billingWebhookContextResolver.ResolveSubscriptionAsync(provider, received, cancellationToken);
            refreshedFrom = TiedAgreement(before, received);
            if (refreshedFrom is not null) {
                if (stripeSubscriptions is null) {
                    return Result.Failure(BillingErrors.WebhookProcessingFailed);
                }
                Result<BillingWebhookEventModel> latest = await stripeSubscriptions.RefreshAsync(received, cancellationToken);
                if (latest.IsFailure) {
                    return Result.Failure(latest.Error);
                }
                webhookEvent = latest.Value;
            }
        }
        try {
            await billingTransactionRunner.ExecuteSerializedAsync(serializationKey, async ct => {
                processingResult = Result.Success();
                if (inboxEvent is not null) {
                    inboxEvent = await billingWebhookEventRepository.GetByIdForUpdateAsync(inboxEvent.TypedId, ct)
                        ?? throw new InvalidOperationException("The webhook inbox event no longer exists.");
                    if (!inboxEvent.CanProcessAt(timeProvider.GetUtcNow().UtcDateTime)) {
                        return;
                    }
                }
                Result<BillingWebhookProcessingContext?> contextResult = await billingWebhookContextResolver.ResolveAsync(
                    provider,
                    webhookEvent,
                    billingWebhookEventRepository,
                    ct);
                if (contextResult.IsFailure) {
                    if (string.Equals(contextResult.Error.Code, BillingErrors.ActivationConflict.Code, StringComparison.Ordinal)) {
                        // Save the conflict before releasing the owner lock. Another activation
                        // can change the subscription between this commit and any later retry.
                        DateTime now = timeProvider.GetUtcNow().UtcDateTime;
                        if (inboxEvent is null) {
                            await billingWebhookEventRepository.AddAsync(BillingWebhookEvent.CreateQuarantined(
                                provider, received.EventId, received.EventType, received.ExternalSubscriptionId, now,
                                JsonSerializer.Serialize(received), contextResult.Error.Code), ct);
                        } else {
                            inboxEvent.QuarantineActivation(now, received.ExternalSubscriptionId);
                            await billingWebhookEventRepository.UpdateAsync(inboxEvent, ct);
                        }
                    }
                    processingResult = Result.Failure(contextResult.Error);
                    return;
                }

                // A commit during the provider GET invalidates that read. Use inbox backoff to fetch again.
                if (checkStripe && contextResult.Value is { ShouldUpdateSubscription: true } resolved &&
                    TiedAgreement(resolved.Subscription, received) != refreshedFrom) {
                    processingResult = Result.Failure(BillingErrors.WebhookProcessingFailed);
                    return;
                }

                BillingWebhookEvent persistedEvent = inboxEvent ??
                    billingWebhookSubscriptionWriter.CreateProcessedEvent(provider, webhookEvent, payload);
                if (inboxEvent is null) {
                    await billingWebhookEventRepository.AddAsync(persistedEvent, ct);
                }

                BillingWebhookProcessingContext? context = contextResult.Value;
                if (context is not null) {
                    await ApplyBusinessEffectsAsync(provider, context.EffectiveEvent, context, ct);
                }

                if (inboxEvent is not null) {
                    inboxEvent.MarkProcessed(timeProvider.GetUtcNow().UtcDateTime);
                    await billingWebhookEventRepository.UpdateAsync(inboxEvent, ct);
                }
            }, cancellationToken);
        } catch (BillingWebhookEventAlreadyProcessedException) {
            return Result.Success();
        } catch (BillingPaymentAlreadyExistsException exception) {
            if (inboxEvent is null) {
                return Result.Success();
            }

            await billingTransactionRunner.ExecuteSerializedAsync(serializationKey, async ct => {
                inboxEvent = await billingWebhookEventRepository.GetByIdForUpdateAsync(inboxEvent.TypedId, ct)
                    ?? throw new InvalidOperationException("The webhook inbox event no longer exists.", exception);
                if (!inboxEvent.CanProcessAt(timeProvider.GetUtcNow().UtcDateTime)) {
                    return;
                }
                inboxEvent.MarkProcessed(timeProvider.GetUtcNow().UtcDateTime);
                await billingWebhookEventRepository.UpdateAsync(inboxEvent, ct);
            },
                cancellationToken);

            return Result.Success();
        }

        return processingResult;
    }

    private sealed record AgreementVersion(Guid Id, string? LastEventId, DateTime? SyncedAt, DateTime? ModifiedAt);

    private static AgreementVersion? TiedAgreement(BillingSubscription? current, BillingWebhookEventModel received) =>
        current is { Provider: BillingProviderNames.Stripe, Status: not ("canceled" or BillingSubscription.PendingCheckoutStatus) } &&
        current.LastWebhookOccurredAtUtc == received.OccurredAtUtc &&
        !string.Equals(current.LastWebhookEventId, received.EventId, StringComparison.Ordinal) &&
        string.Equals(current.ExternalSubscriptionId, received.ExternalSubscriptionId, StringComparison.Ordinal) &&
        string.Equals(current.ExternalCustomerId, received.ExternalCustomerId, StringComparison.Ordinal)
            ? new AgreementVersion(current.Id, current.LastWebhookEventId, current.LastSyncedAtUtc, current.ModifiedOnUtc)
            : null;

    private async Task ApplyBusinessEffectsAsync(
        string provider,
        BillingWebhookEventModel webhookEvent,
        BillingWebhookProcessingContext context,
        CancellationToken cancellationToken) {
        BillingSubscription? updatedSubscription = context.Subscription;
        if (context.ShouldUpdateSubscription) {
            updatedSubscription = await billingWebhookSubscriptionWriter.UpsertAsync(
                provider,
                webhookEvent,
                context.Subscription,
                context.User,
                cancellationToken);

            await cancellationRecorder.SynchronizeAsync(updatedSubscription, "paddle", cancellationToken);

            await billingWebhookPremiumRoleSyncer.SyncAsync(
                context.User,
                updatedSubscription,
                webhookEvent,
                cancellationToken);
        }

        await billingWebhookPaymentRecorder.AddIfPresentAsync(
            updatedSubscription,
            context.User.UserId,
            provider,
            webhookEvent,
            cancellationToken);
    }
}

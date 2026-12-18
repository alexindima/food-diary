using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Billing.Domain.Entities;

namespace FoodDiary.Modules.Billing.Application.Commands.ProcessBillingWebhook;

public sealed class BillingWebhookSubscriptionWriter(
    IBillingSubscriptionWriteRepository billingSubscriptionRepository,
    TimeProvider dateTimeProvider) {
    public BillingWebhookEvent CreateProcessedEvent(
        string provider,
        BillingWebhookEventModel webhookEvent,
        string payload) =>
        BillingWebhookEvent.CreateProcessed(
            provider,
            webhookEvent.EventId,
            webhookEvent.EventType,
            webhookEvent.GetExternalObjectId(),
            dateTimeProvider.GetUtcNow().UtcDateTime,
            payload);

    public async Task<BillingSubscription> UpsertAsync(
        string provider,
        BillingWebhookEventModel webhookEvent,
        BillingSubscription? subscription,
        UserBillingProfileModel user,
        CancellationToken cancellationToken) {
        BillingSubscription currentSubscription = subscription ?? BillingSubscription.CreatePending(
            user.UserId,
            provider,
            webhookEvent.ExternalCustomerId,
            webhookEvent.ExternalPriceId,
            webhookEvent.Plan);

        bool failedRenewal = webhookEvent.IsRenewal && !string.Equals(webhookEvent.Status, "active", StringComparison.Ordinal);
        DateTime now = dateTimeProvider.GetUtcNow().UtcDateTime;
        DateTime? retryAt = failedRenewal && string.Equals(currentSubscription.ExternalSubscriptionId,
            webhookEvent.ExternalSubscriptionId, StringComparison.Ordinal)
            ? currentSubscription.NextBillingAttemptUtc
            : null;
        currentSubscription.ApplyProviderSnapshot(
            provider,
            webhookEvent.ExternalSubscriptionId,
            webhookEvent.ExternalPaymentMethodId,
            webhookEvent.ExternalPriceId,
            webhookEvent.Plan,
            failedRenewal ? "past_due" : webhookEvent.Status,
            failedRenewal ? currentSubscription.CurrentPeriodStartUtc : webhookEvent.CurrentPeriodStartUtc,
            failedRenewal ? currentSubscription.CurrentPeriodEndUtc : webhookEvent.CurrentPeriodEndUtc,
            webhookEvent.CancelAtPeriodEnd,
            webhookEvent.CanceledAtUtc,
            webhookEvent.TrialStartUtc,
            webhookEvent.TrialEndUtc,
            webhookEvent.EventId,
            now,
            webhookEvent.ProviderMetadataJson,
            webhookEvent.OccurredAtUtc);
        if (failedRenewal) {
            currentSubscription.MarkRenewalFailed(retryAt ?? now.AddHours(1), webhookEvent.EventId, now, webhookEvent.ProviderMetadataJson);
        } else if (webhookEvent.IsRenewal && currentSubscription.CurrentPeriodEndUtc <= now) {
            currentSubscription.SuspendRenewal(now);
        }
        if (webhookEvent.IsRenewal) {
            BillingRenewalSettlement.ApplyAccountState(currentSubscription, user, webhookEvent.Status, now);
        }

        if (subscription is null) {
            await billingSubscriptionRepository.AddAsync(currentSubscription, cancellationToken);
        } else {
            await billingSubscriptionRepository.UpdateAsync(currentSubscription, cancellationToken);
        }

        return currentSubscription;
    }
}

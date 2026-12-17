using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Common;
using FoodDiary.Modules.Billing.Application.Models;
using FoodDiary.Modules.Billing.Application.Queries.GetBillingOverview;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfile;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Billing.Application.Commands.CancelSubscription;

public sealed class CancelSubscriptionCommandHandler(
    ISender sender,
    IBillingSubscriptionWriteRepository subscriptions,
    IBillingPaymentReadRepository payments,
    IBillingProviderGatewayAccessor gateways,
    IBillingCheckoutLock checkoutLock,
    IBillingTransactionRunner transactionRunner,
    BillingCancellationRecorder recorder,
    BillingAccessService access,
    TimeProvider timeProvider) : IRequestHandler<CancelSubscriptionCommand, Result<BillingCancellationModel>> {
    public async Task<Result<BillingCancellationModel>> Handle(CancelSubscriptionCommand request, CancellationToken cancellationToken) {
        Result<UserId> owner = await BillingCurrentUserAccessResolver.ResolveAsync(request.UserId, sender, cancellationToken);
        if (owner.IsFailure) {
            return Result.Failure<BillingCancellationModel>(owner.Error);
        }
        UserId userId = owner.Value;
        await using IAsyncDisposable lease = await checkoutLock.AcquireAsync(userId.Value, cancellationToken);
        BillingSubscription? before = await subscriptions.GetByUserIdAsync(userId, cancellationToken);
        if (before is not { Provider: BillingProviderNames.Paddle or BillingProviderNames.TelegramStars, ExternalSubscriptionId: { } externalId } ||
            !IsCancellationStateKnown(before.Status) ||
            string.IsNullOrWhiteSpace(externalId) || string.IsNullOrWhiteSpace(before.ExternalCustomerId) ||
            !string.Equals(request.ExpectedAgreementVersion, BillingAgreementVersion.FromSubscription(before), StringComparison.Ordinal)) {
            return Result.Failure<BillingCancellationModel>(BillingErrors.CancellationUnavailable);
        }
        Guid subscriptionId = before.Id;
        string? eventBeforeRequest = before.LastWebhookEventId;
        string customerId = before.ExternalCustomerId;
        BillingCancellationSnapshotModel? confirmation = null;
        if (!IsCancellationConfirmed(before)) {
            IBillingProviderGateway? gateway = gateways.GetProviderOrDefault(before.Provider);
            if (gateway is null || (before.Provider is BillingProviderNames.TelegramStars &&
                !await TelegramStarsBillingState.HasConfirmedFirstChargeAsync(before, payments, cancellationToken))) {
                return Result.Failure<BillingCancellationModel>(BillingErrors.CancellationUnavailable);
            }
            Result<BillingCancellationSnapshotModel> provider = await gateway.CancelSubscriptionAsync(
                new BillingCancellationRequestModel(externalId, customerId, before.ExternalPaymentMethodId,
                    before.CurrentPeriodStartUtc, before.CurrentPeriodEndUtc), cancellationToken);
            if (provider.IsFailure) {
                return Result.Failure<BillingCancellationModel>(provider.Error);
            }
            confirmation = provider.Value;
        }
        Guid? cancellationId = null;
        Error? error = null;
        using CancellationTokenSource commit = ProviderCommitDeadline.Start();
        await transactionRunner.ExecuteSerializedAsync(BillingOperationLockKeys.ForUser(userId.Value), async token => {
            error = null;
            cancellationId = null;
            BillingSubscription? current = await subscriptions.GetByUserIdAsync(userId, token);
            Result<UserBillingProfileModel> user = await sender.Send(new GetUserBillingProfileQuery(userId), token);
            if (user.IsFailure) {
                error = user.Error;
                return;
            }
            if (current is null || !IsCancellationStateKnown(current.Status) || current.Id != subscriptionId || !string.Equals(current.Provider, before.Provider, StringComparison.Ordinal) ||
                !string.Equals(current.ExternalSubscriptionId, externalId, StringComparison.Ordinal) || !string.Equals(current.ExternalCustomerId, customerId, StringComparison.Ordinal)) {
                error = BillingErrors.CancellationUnavailable;
                return;
            }
            if (confirmation is null) {
                // A previous commit may have succeeded even when its overview or HTTP response was lost.
                if (IsCancellationConfirmed(current)) {
                    cancellationId = (await recorder.SynchronizeAsync(current, "fooddiary", token))?.Id;
                }
                return;
            }
            BillingCancellationSnapshotModel snapshot = confirmation;
            if (current.Provider is BillingProviderNames.TelegramStars) {
                // Telegram confirms only the renewal switch. The echoed period predates HTTP and
                // a signed payment or refund may have changed it while cancellation was in flight.
                bool refunded = current.Status is "refunded";
                snapshot = snapshot with {
                    Status = refunded ? "canceled" : current.Status,
                    CurrentPeriodStartUtc = current.CurrentPeriodStartUtc,
                    CurrentPeriodEndUtc = current.CurrentPeriodEndUtc,
                    CanceledAtUtc = refunded ? snapshot.ObservedAtUtc : current.CanceledAtUtc,
                    EffectiveAtUtc = refunded ? snapshot.ObservedAtUtc : current.CurrentPeriodEndUtc ?? snapshot.EffectiveAtUtc,
                };
            }
            if (current.LastWebhookOccurredAtUtc > snapshot.ObservedAtUtc ||
                (current.LastWebhookOccurredAtUtc == snapshot.ObservedAtUtc &&
                 !string.Equals(current.LastWebhookEventId, eventBeforeRequest, StringComparison.Ordinal))) {
                // A newer signed webhook (including a resumed renewal) wins over the older HTTP response.
                if (!current.CancelAtPeriodEnd && current.Status is not "canceled") {
                    error = BillingErrors.CancellationUnavailable;
                    return;
                }
            } else {
                current.ApplyProviderSnapshot(current.Provider, externalId, current.ExternalPaymentMethodId, current.ExternalPriceId,
                    current.Plan, snapshot.Status, snapshot.CurrentPeriodStartUtc, snapshot.CurrentPeriodEndUtc,
                    snapshot.CancelAtPeriodEnd, snapshot.CanceledAtUtc, current.TrialStartUtc, current.TrialEndUtc,
                    "api-cancel:" + snapshot.ObservedAtUtc.Ticks, timeProvider.GetUtcNow().UtcDateTime,
                    current.Provider is BillingProviderNames.TelegramStars ? null : current.ProviderMetadataJson, snapshot.ObservedAtUtc);
                await subscriptions.UpdateAsync(current, token);
                await access.EnsurePremiumRoleAsync(user.Value, current,
                    access.ShouldHavePremiumAccess(current.Status, current.CurrentPeriodEndUtc, current.Provider), token);
            }
            BillingCancellation? cancellation = await recorder.SynchronizeAsync(current, "fooddiary", token);
            cancellationId = cancellation?.Id;
        }, commit.Token);
        if (error is not null || cancellationId is null) {
            return Result.Failure<BillingCancellationModel>(error ?? BillingErrors.CancellationUnavailable);
        }
        Result<BillingOverviewModel> overview = await sender.Send(new GetBillingOverviewQuery(userId.Value), commit.Token);
        return overview.IsFailure
            ? Result.Failure<BillingCancellationModel>(overview.Error)
            : Result.Success(new BillingCancellationModel(cancellationId.Value, overview.Value));
    }

    private static bool IsCancellationConfirmed(BillingSubscription subscription) =>
        subscription.Status is "canceled" || (subscription.CancelAtPeriodEnd && subscription.Status is not "refunded" &&
            !TelegramStarsBillingState.IsRefundCancellationPending(subscription.ProviderMetadataJson));

    private static bool IsCancellationStateKnown(string status) =>
        status is "active" or "trialing" or "past_due" or "paused" or "canceled" or "refunded";

}

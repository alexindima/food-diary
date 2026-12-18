using FoodDiary.Modules.Billing.Domain.Renewals;
using FoodDiary.Modules.Billing.Domain.ValueObjects;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfileIncludingDeleted;
using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Contracts.Commands.RenewDueSubscriptions;
using FoodDiary.Modules.Billing.Contracts.Models;
using FoodDiary.Modules.Billing.Application.Services;
using System.Globalization;
using System.Text.Json;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Billing.Application.Common;

namespace FoodDiary.Modules.Billing.Application.Commands.RenewDueSubscriptions;

public sealed class RenewDueSubscriptionsCommandHandler(
    IBillingSubscriptionWriteRepository billingSubscriptionRepository,
    IBillingPaymentWriteRepository billingPaymentRepository,
    ISender billingUserContextService,
    IBillingTransactionRunner billingTransactionRunner,
    IEnumerable<IBillingRecurringProviderGateway> recurringProviderGateways,
    BillingAccessService billingAccessService,
    TimeProvider dateTimeProvider) : IRequestHandler<RenewDueSubscriptionsCommand, BillingRenewalRunResult> {
    private static readonly TimeSpan FailedRenewalRetryDelay = TimeSpan.FromHours(1);

    private readonly Dictionary<string, IBillingRecurringProviderGateway> _recurringGateways = recurringProviderGateways
        .ToDictionary(gateway => gateway.Provider, StringComparer.OrdinalIgnoreCase);

    private enum RenewalOutcome {
        Renewed = 0,
        Failed = 1,
        Skipped = 2,
    }

    public async Task<BillingRenewalRunResult> Handle(
        RenewDueSubscriptionsCommand request,
        CancellationToken cancellationToken) {
        if (!TryGetRecurringGateway(request.Provider, out IBillingRecurringProviderGateway recurringGateway)) {
            throw new InvalidOperationException("No recurring billing gateway is registered for the configured provider.");
        }

        DateTime now = dateTimeProvider.GetUtcNow().UtcDateTime;
        IReadOnlyList<BillingSubscription> subscriptions = await billingSubscriptionRepository.GetDueForRenewalAsync(
            recurringGateway.Provider,
            now,
            request.BatchSize,
            cancellationToken);
        int renewed = 0;
        int failed = 0;

        foreach (BillingSubscription subscription in subscriptions) {
            cancellationToken.ThrowIfCancellationRequested();

            RenewalOutcome outcome = await ProcessSubscriptionRenewalAsync(
                subscription,
                recurringGateway,
                now,
                cancellationToken);
            if (outcome == RenewalOutcome.Renewed) {
                renewed++;
            } else if (outcome == RenewalOutcome.Failed) {
                failed++;
            }
        }

        return new BillingRenewalRunResult(subscriptions.Count, renewed, failed);
    }

    private bool TryGetRecurringGateway(
        string provider,
        out IBillingRecurringProviderGateway recurringGateway) {
        if (!string.IsNullOrWhiteSpace(provider) &&
            _recurringGateways.TryGetValue(provider.Trim(), out recurringGateway!)) {
            return true;
        }

        recurringGateway = null!;
        return false;
    }

    private async Task<RenewalOutcome> ProcessSubscriptionRenewalAsync(
        BillingSubscription subscription,
        IBillingRecurringProviderGateway recurringGateway,
        DateTime now,
        CancellationToken cancellationToken) {
        UserId userId = subscription.UserId;
        RenewalSnapshot? snapshot = null;
        string? verifyPaymentId = null;
        bool canDispatch = false;
        await billingTransactionRunner.ExecuteSerializedAsync(BillingOperationLockKeys.ForUser(userId.Value), async ct => {
            // The batch may be stale after another payment or cancellation. Reload after acquiring the user lock.
            snapshot = null;
            verifyPaymentId = null;
            canDispatch = false;
            BillingSubscription? current = await billingSubscriptionRepository.GetByUserIdAsync(userId, ct);
            if (current is not null &&
                string.Equals(current.Provider, recurringGateway.Provider, StringComparison.OrdinalIgnoreCase) &&
                current.Status is "active" or "trialing" or "past_due" &&
                !current.CancelAtPeriodEnd && current.NextBillingAttemptUtc <= now) {
                subscription = current;
                if (!HasIncompleteBillingDetails(current)) {
                    UserBillingProfileModel? owner = await billingUserContextService.Send(
                        new GetUserBillingProfileIncludingDeletedQuery(userId), ct);
                    canDispatch = owner is { IsActive: true, IsDeleted: false };
                    verifyPaymentId = await PrepareRenewalAsync(current, canDispatch, ct);
                }
                snapshot = Capture(current);
            }
        }, cancellationToken);
        if (snapshot is null) {
            return RenewalOutcome.Skipped;
        }
        if (HasIncompleteBillingDetails(subscription)) {
            await MarkRenewalFailedAsync(
                    snapshot,
                    "Renewal skipped because subscription billing details are incomplete.",
                    cancellationToken);
            return RenewalOutcome.Failed;
        }

        // Losing access forbids a new charge, but must not strand a payment already at the provider.
        if (verifyPaymentId is null && !canDispatch) {
            await SkipRenewalForInaccessibleUserAsync(snapshot, now, cancellationToken);
            return RenewalOutcome.Failed;
        }

        // Check the clock again after committing the intent. A slow batch can cross either cutoff.
        if (verifyPaymentId is null &&
            (snapshot.Request.IdempotenceKey.Length == 0 || snapshot.AttemptStartedAtUtc is null || !BillingRenewalPolicy.CanCharge(
                snapshot.Request.CurrentPeriodEndUtc, snapshot.AttemptStartedAtUtc, dateTimeProvider.GetUtcNow().UtcDateTime))) {
            await MarkRenewalFailedAsync(snapshot, "Automatic renewal stopped. Reconcile the prior payment or resume via checkout.",
                cancellationToken, suspend: true);
            return RenewalOutcome.Failed;
        }

        Result<BillingRecurringPaymentModel> renewalResult = verifyPaymentId is null
            ? await recurringGateway.CreateRecurringPaymentAsync(snapshot.Request, cancellationToken)
            : await recurringGateway.GetRecurringPaymentAsync(verifyPaymentId, snapshot.Request, cancellationToken);
        if (renewalResult.IsFailure) {
            await MarkRenewalFailedAsync(snapshot, renewalResult.Error.Message, cancellationToken);
            return RenewalOutcome.Failed;
        }

        try {
            await ApplyRenewalResultAsync(
                snapshot,
                renewalResult.Value,
                recurringGateway.Provider,
                dateTimeProvider.GetUtcNow().UtcDateTime,
                cancellationToken);
        } catch (BillingPaymentAlreadyExistsException) {
            return RenewalOutcome.Renewed;
        }

        return string.Equals(renewalResult.Value.Status, "active", StringComparison.OrdinalIgnoreCase)
            ? RenewalOutcome.Renewed
            : RenewalOutcome.Failed;
    }

    private static bool HasIncompleteBillingDetails(BillingSubscription subscription) =>
        string.IsNullOrWhiteSpace(subscription.ExternalPaymentMethodId) ||
        string.IsNullOrWhiteSpace(subscription.Plan);

    private async Task SkipRenewalForInaccessibleUserAsync(
        RenewalSnapshot snapshot,
        DateTime skippedAtUtc,
        CancellationToken cancellationToken) {
        await billingTransactionRunner.ExecuteSerializedAsync(BillingOperationLockKeys.ForUser(snapshot.Request.UserId), async ct => {
            BillingSubscription subscription = await billingSubscriptionRepository.GetByUserIdAsync(new UserId(snapshot.Request.UserId), ct)
                ?? throw new InvalidOperationException("The subscription no longer exists.");
            if (Capture(subscription) != snapshot) {
                return;
            }
            UserBillingProfileModel? owner = await billingUserContextService.Send(
                new GetUserBillingProfileIncludingDeletedQuery(subscription.UserId), ct);
            if (owner is { IsActive: true, IsDeleted: false }) {
                return;
            }
            subscription.MarkRenewalSkippedForInaccessibleUser(
                BuildRenewalSkippedEventId(subscription, skippedAtUtc),
                skippedAtUtc,
                SerializeReason("Renewal skipped because subscription user is not accessible."));
            await billingAccessService.RevokeManagedPremiumRoleAsync(subscription, ct);

            await billingSubscriptionRepository.UpdateAsync(subscription, ct);
        }, cancellationToken);
    }

    private async Task<string?> PrepareRenewalAsync(BillingSubscription subscription, bool canDispatch, CancellationToken cancellationToken) {
        BillingPayment? previous = string.IsNullOrWhiteSpace(subscription.ExternalSubscriptionId)
            ? null
            : await billingPaymentRepository.GetByExternalPaymentIdAsync(subscription.Provider, subscription.ExternalSubscriptionId, cancellationToken);
        if (previous is { Kind: BillingPaymentKinds.Renewal, Status: "pending" or "past_due" }) {
            // Reading a known payment remains safe even after the POST deadline.
            return previous.ExternalPaymentId;
        }
        DateTime now = dateTimeProvider.GetUtcNow().UtcDateTime;
        if (!canDispatch || subscription.RenewalAttemptKey is not null ||
            !BillingRenewalPolicy.CanCharge(subscription.CurrentPeriodEndUtc, subscription.RenewalAttemptStartedAtUtc, now)) {
            return null;
        }

        string? decline = previous is { Kind: BillingPaymentKinds.Renewal, Status: "canceled" }
            ? previous.ExternalPaymentId : null;
        if (subscription.Status is "past_due" && (decline is null ||
            subscription.LastWebhookEventId?.StartsWith("billing-renewal-failed:", StringComparison.Ordinal) == true)) {
            // An old installation may have sent a charge without recording its first dispatch time.
            return null;
        }
        // The owner transaction saves this tracked entity before the provider call, including on worker restart.
        subscription.BeginRenewalAttempt(BillingRenewalPolicy.AttemptKey(
            subscription.TypedId, subscription.CurrentPeriodEndUtc, subscription.Plan, decline), now);
        return null;
    }

    private async Task ApplyRenewalResultAsync(
        RenewalSnapshot snapshot,
        BillingRecurringPaymentModel renewal,
        string provider,
        DateTime renewedAtUtc,
        CancellationToken cancellationToken) {
        await billingTransactionRunner.ExecuteSerializedAsync(BillingOperationLockKeys.ForUser(snapshot.Request.UserId), async ct => {
            BillingSubscription subscription = await billingSubscriptionRepository.GetByUserIdAsync(new UserId(snapshot.Request.UserId), ct)
                ?? throw new InvalidOperationException("The subscription no longer exists.");
            bool isCurrent = Capture(subscription) == snapshot;
            await RecordRenewalPaymentAsync(snapshot, subscription, renewal, provider, ct);
            if (!isCurrent) {
                return;
            }

            bool succeeded = string.Equals(renewal.Status, "active", StringComparison.OrdinalIgnoreCase);
            subscription.ApplyProviderSnapshot(
                provider,
                renewal.PaymentId,
                renewal.PaymentMethodId,
                renewal.PriceId,
                renewal.Plan,
                succeeded ? "active" : "past_due",
                succeeded ? renewal.CurrentPeriodStartUtc : subscription.CurrentPeriodStartUtc,
                succeeded ? renewal.CurrentPeriodEndUtc : subscription.CurrentPeriodEndUtc,
                cancelAtPeriodEnd: false,
                canceledAtUtc: null,
                trialStartUtc: null,
                trialEndUtc: null,
                renewal.EventId,
                renewedAtUtc,
                renewal.ProviderMetadataJson,
                renewal.OccurredAtUtc);
            if (!succeeded) {
                DateTime completedAtUtc = dateTimeProvider.GetUtcNow().UtcDateTime;
                subscription.MarkRenewalFailed(completedAtUtc.Add(FailedRenewalRetryDelay), renewal.EventId, completedAtUtc, renewal.ProviderMetadataJson);
            } else if (subscription.CurrentPeriodEndUtc <= renewedAtUtc) {
                // A late GET may reconcile a payment for a period which already elapsed.
                subscription.SuspendRenewal(renewedAtUtc);
            }
            await billingSubscriptionRepository.UpdateAsync(subscription, ct);

            UserBillingProfileModel? user = await billingUserContextService.Send(new GetUserBillingProfileIncludingDeletedQuery(UserId: subscription.UserId), ct);
            if (user is not { IsActive: true, IsDeleted: false }) {
                if (renewal.Status is not ("pending" or "past_due")) {
                    subscription.MarkRenewalSkippedForInaccessibleUser(
                        BuildRenewalSkippedEventId(subscription, renewedAtUtc),
                        renewedAtUtc,
                        SerializeReason("User became inaccessible while the renewal payment was being processed."));
                }
                await billingAccessService.RevokeManagedPremiumRoleAsync(subscription, ct);
                await billingSubscriptionRepository.UpdateAsync(subscription, ct);
                return;
            }

            bool shouldHavePremium = billingAccessService.ShouldHavePremiumAccess(
                subscription.Status,
                subscription.CurrentPeriodEndUtc);
            await billingAccessService.EnsurePremiumRoleAsync(user, subscription, shouldHavePremium, ct);
        }, cancellationToken);
    }

    private async Task RecordRenewalPaymentAsync(
        RenewalSnapshot snapshot,
        BillingSubscription subscription,
        BillingRecurringPaymentModel renewal,
        string provider,
        CancellationToken cancellationToken) {
        BillingPayment? existingPayment = await billingPaymentRepository.GetByExternalPaymentIdAsync(
            provider,
            renewal.PaymentId,
            cancellationToken);
        if (existingPayment is not null) {
            // Payment history has its own ordering; a provider switch must not discard a verified payment outcome.
            if (existingPayment.Status is "pending" or "past_due" &&
                existingPayment.ApplyProviderObservation(
                    existingPayment.SubscriptionReference, snapshot.Request.CustomerId, renewal.PaymentId,
                    renewal.PaymentMethodId, renewal.PriceId, renewal.Plan, renewal.Status, BillingPaymentKinds.Renewal,
                    BillingPaymentFinancials.FromFields(renewal.Amount, renewal.Currency),
                    renewal.CurrentPeriodStartUtc, renewal.CurrentPeriodEndUtc, renewal.EventId,
                    renewal.ProviderMetadataJson, renewal.OccurredAtUtc)) {
                await billingPaymentRepository.UpdateAsync(existingPayment, cancellationToken);
            }
            return;
        }

        var payment = BillingPayment.CreateWithFinancials(
            userId: new UserId(snapshot.Request.UserId),
            billingSubscriptionId: subscription.TypedId == snapshot.Request.BillingSubscriptionId ? subscription.TypedId : null,
            provider: provider,
            externalPaymentId: renewal.PaymentId,
            externalCustomerId: snapshot.Request.CustomerId,
            externalSubscriptionId: renewal.PaymentId,
            externalPaymentMethodId: renewal.PaymentMethodId,
            externalPriceId: renewal.PriceId,
            plan: renewal.Plan,
            status: renewal.Status,
            kind: BillingPaymentKinds.Renewal,
            financials: BillingPaymentFinancials.FromFields(
            amount: renewal.Amount,
            currency: renewal.Currency,
            tax: null,
            fee: null,
            earnings: null,
            payoutCurrency: null,
            payoutEarnings: null),
            currentPeriodStartUtc: renewal.CurrentPeriodStartUtc,
            currentPeriodEndUtc: renewal.CurrentPeriodEndUtc,
            webhookEventId: renewal.EventId,
            providerMetadataJson: renewal.ProviderMetadataJson,
            occurredAtUtc: renewal.OccurredAtUtc);
        await billingPaymentRepository.AddAsync(payment, cancellationToken);
    }

    private static string BuildRenewalFailureEventId(BillingSubscription subscription, DateTime failedAtUtc) =>
        string.Create(CultureInfo.InvariantCulture, $"billing-renewal-failed:{subscription.Id:N}:{failedAtUtc:yyyyMMddHHmmss}");

    private static string BuildRenewalSkippedEventId(BillingSubscription subscription, DateTime skippedAtUtc) =>
        string.Create(CultureInfo.InvariantCulture, $"billing-renewal-skipped-inaccessible-user:{subscription.Id:N}:{skippedAtUtc:yyyyMMddHHmmss}");

    private async Task MarkRenewalFailedAsync(
        RenewalSnapshot snapshot,
        string reason,
        CancellationToken cancellationToken, bool suspend = false) {
        DateTime now = dateTimeProvider.GetUtcNow().UtcDateTime;
        await billingTransactionRunner.ExecuteSerializedAsync(BillingOperationLockKeys.ForUser(snapshot.Request.UserId), async ct => {
            BillingSubscription subscription = await billingSubscriptionRepository.GetByUserIdAsync(new UserId(snapshot.Request.UserId), ct)
                ?? throw new InvalidOperationException("The subscription no longer exists.");
            if (Capture(subscription) != snapshot) {
                return;
            }
            subscription.MarkRenewalFailed(
                now.Add(FailedRenewalRetryDelay),
                BuildRenewalFailureEventId(subscription, now),
                now,
                SerializeReason(reason));
            if (suspend) {
                subscription.SuspendRenewal(now);
            }
            await billingSubscriptionRepository.UpdateAsync(subscription, ct);

            UserBillingProfileModel? failedRenewalUser = await billingUserContextService.Send(new GetUserBillingProfileIncludingDeletedQuery(UserId: subscription.UserId), ct);
            bool shouldHavePremium = billingAccessService.ShouldHavePremiumAccess(
                subscription.Status,
                subscription.CurrentPeriodEndUtc);
            if (failedRenewalUser is { IsActive: true, IsDeleted: false }) {
                await billingAccessService.EnsurePremiumRoleAsync(
                    failedRenewalUser,
                    subscription,
                    shouldHavePremium,
                    ct);
            } else if (!shouldHavePremium) {
                await billingAccessService.RevokeManagedPremiumRoleAsync(subscription, ct);
            }
        }, cancellationToken);
    }

    private static string SerializeReason(string reason) => JsonSerializer.Serialize(new { reason });

    private static RenewalSnapshot Capture(BillingSubscription subscription) => new(
        new BillingRecurringPaymentRequestModel(subscription.UserId.Value, subscription.TypedId,
            subscription.ExternalCustomerId, subscription.ExternalPaymentMethodId!, subscription.Plan!,
            subscription.CurrentPeriodEndUtc, subscription.RenewalAttemptKey ?? string.Empty),
        subscription.Provider, subscription.ExternalSubscriptionId, subscription.LastWebhookEventId,
        subscription.LastSyncedAtUtc, subscription.LastWebhookOccurredAtUtc, subscription.Status,
        subscription.CancelAtPeriodEnd, subscription.NextBillingAttemptUtc, subscription.RenewalAttemptStartedAtUtc);

    private sealed record RenewalSnapshot(
        BillingRecurringPaymentRequestModel Request,
        string Provider,
        string? ExternalSubscriptionId,
        string? LastWebhookEventId,
        DateTime? LastSyncedAtUtc,
        DateTime? LastWebhookOccurredAtUtc,
        string Status,
        bool CancelAtPeriodEnd,
        DateTime? NextBillingAttemptUtc,
        DateTime? AttemptStartedAtUtc);
}

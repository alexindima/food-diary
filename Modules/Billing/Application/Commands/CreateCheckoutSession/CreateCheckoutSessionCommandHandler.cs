using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Billing.Domain.ValueObjects;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfile;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Billing.Application.Common;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Mediator;
using FoodDiary.Results;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using System.Security.Cryptography;
using System.Text;
using System.Globalization;

namespace FoodDiary.Modules.Billing.Application.Commands.CreateCheckoutSession;

public sealed class CreateCheckoutSessionCommandHandler(
    ISender billingUserContextService,
    IBillingSubscriptionWriteRepository billingSubscriptionRepository,
    IBillingPaymentWriteRepository billingPaymentRepository,
    IBillingProviderGatewayAccessor billingProviderGatewayAccessor,
    TimeProvider dateTimeProvider,
    IBillingCheckoutLock billingCheckoutLock,
    IBillingTransactionRunner transactionRunner,
    IBillingWebhookEventReadRepository inbox)
    : IRequestHandler<CreateCheckoutSessionCommand, Result<BillingCheckoutSessionModel>> {
    public async Task<Result<BillingCheckoutSessionModel>> Handle(
        CreateCheckoutSessionCommand request,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await ResolveUserIdAsync(request, cancellationToken);
        if (userIdResult.IsFailure) {
            return BillingCurrentUserAccessResolver.ToFailure<BillingCheckoutSessionModel>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        await using IAsyncDisposable checkoutLock = await billingCheckoutLock
            .AcquireAsync(userId.Value, cancellationToken);
        Result<UserBillingProfileModel> userResult = await billingUserContextService.Send(new GetUserBillingProfileQuery(UserId: userId), cancellationToken);
        if (userResult.IsFailure) {
            return Result.Failure<BillingCheckoutSessionModel>(userResult.Error);
        }

        UserBillingProfileModel user = userResult.Value;
        IBillingProviderGateway? billingProvider = ResolveBillingProvider(request.Provider);
        if (billingProvider is null) {
            return Result.Failure<BillingCheckoutSessionModel>(BillingErrors.ProviderNotConfigured(request.Provider ?? string.Empty));
        }
        bool stars = string.Equals(billingProvider.Provider, BillingProviderNames.TelegramStars, StringComparison.OrdinalIgnoreCase);
        if (stars && user.TelegramUserId is not > 0) {
            return Result.Failure<BillingCheckoutSessionModel>(BillingErrors.TelegramNotLinked);
        }
        if (!stars && !BillingCheckoutAvailability.HasConfirmedEmail(user)) {
            return Result.Failure<BillingCheckoutSessionModel>(UserErrors.EmailRequired);
        }
        BillingSubscription? existingSubscription = await billingSubscriptionRepository.GetByUserIdAsync(userId, cancellationToken);
        if (await HasUnsettledPaymentAsync(existingSubscription, cancellationToken)) {
            return Result.Failure<BillingCheckoutSessionModel>(BillingErrors.CheckoutAlreadyInProgress);
        }
        if (IsCheckoutBlocked(user, existingSubscription, dateTimeProvider.GetUtcNow().UtcDateTime)) {
            return Result.Failure<BillingCheckoutSessionModel>(BillingErrors.SubscriptionAlreadyActive);
        }

        string plan = request.Plan.Trim().ToLowerInvariant();
        if (IsCheckoutInProgress(existingSubscription, dateTimeProvider.GetUtcNow().UtcDateTime)) {
            if (stars) {
                return await ResumeStarsCheckoutAsync(userId, user.TelegramUserId!.Value, plan,
                    CaptureVersion(existingSubscription), cancellationToken);
            }
            return Result.Failure<BillingCheckoutSessionModel>(BillingErrors.CheckoutAlreadyInProgress);
        }

        CheckoutVersion? originalVersion = CaptureVersion(existingSubscription);
        Result<BillingCheckoutSessionModel> sessionResult = await billingProvider.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(
                userId.Value,
                user.Email ?? string.Empty,
                plan,
                string.Equals(existingSubscription?.Provider, billingProvider.Provider, StringComparison.OrdinalIgnoreCase)
                    ? existingSubscription?.ExternalCustomerId
                    : null,
                ResolveIdempotencyKey(request.IdempotencyKey, userId, plan), user.TelegramUserId),
            cancellationToken);
        if (sessionResult.IsFailure) {
            return Result.Failure<BillingCheckoutSessionModel>(sessionResult.Error);
        }

        BillingCheckoutSessionModel session = sessionResult.Value;
        if (stars && !TelegramStarsInvoiceMetadata.IsSupportedPeriod(session.SubscriptionPeriodSeconds)) {
            return Result.Failure<BillingCheckoutSessionModel>(BillingErrors.ProviderOperationFailed(
                billingProvider.Provider, "Invalid subscription period."));
        }

        var result = Result.Success(session);
        using CancellationTokenSource commit = ProviderCommitDeadline.Start();
        await transactionRunner.ExecuteSerializedAsync(BillingOperationLockKeys.ForUser(userId.Value), async token => {
            // The transaction resets tracking; never save the entity read before provider HTTP.
            Result<UserBillingProfileModel> currentUser = await billingUserContextService.Send(new GetUserBillingProfileQuery(UserId: userId), token);
            if (currentUser.IsFailure) {
                result = Result.Failure<BillingCheckoutSessionModel>(currentUser.Error);
                return;
            }
            if (stars && currentUser.Value.TelegramUserId != user.TelegramUserId) {
                result = Result.Failure<BillingCheckoutSessionModel>(BillingErrors.TelegramNotLinked);
                return;
            }
            BillingSubscription? current = await billingSubscriptionRepository.GetByUserIdAsync(userId, token);
            if (!stars && !BillingCheckoutAvailability.HasConfirmedEmail(currentUser.Value)) {
                result = Result.Failure<BillingCheckoutSessionModel>(UserErrors.EmailRequired);
                return;
            }
            if (IsCheckoutBlocked(currentUser.Value, current, dateTimeProvider.GetUtcNow().UtcDateTime)) {
                result = Result.Failure<BillingCheckoutSessionModel>(BillingErrors.SubscriptionAlreadyActive);
                return;
            }
            // A payment or refund may arrive during provider HTTP without changing the subscription version.
            if (CaptureVersion(current) != originalVersion || await HasUnsettledPaymentAsync(current, token)) {
                result = Result.Failure<BillingCheckoutSessionModel>(BillingErrors.CheckoutAlreadyInProgress);
                return;
            }
            BillingPayment? savedCheckout = await billingPaymentRepository.GetByExternalPaymentIdAsync(
                billingProvider.Provider, session.SessionId, token);
            if (savedCheckout is not null) {
                bool matches = current is not null && savedCheckout.UserId == userId &&
                    savedCheckout.BillingSubscriptionId == current.Id &&
                    string.Equals(savedCheckout.Kind, BillingPaymentKinds.Checkout, StringComparison.Ordinal) &&
                    string.Equals(savedCheckout.Status, BillingSubscription.PendingCheckoutStatus, StringComparison.Ordinal) &&
                    string.Equals(current.Status, BillingSubscription.PendingCheckoutStatus, StringComparison.Ordinal) &&
                    string.Equals(current.Provider, billingProvider.Provider, StringComparison.Ordinal) &&
                    string.Equals(savedCheckout.ExternalCustomerId, session.CustomerId, StringComparison.Ordinal) && string.Equals(current.ExternalCustomerId, session.CustomerId, StringComparison.Ordinal) &&
                    string.Equals(savedCheckout.ExternalPriceId, session.PriceId, StringComparison.Ordinal) && string.Equals(current.ExternalPriceId, session.PriceId, StringComparison.Ordinal) &&
                    string.Equals(savedCheckout.Plan, session.Plan, StringComparison.Ordinal) && string.Equals(current.Plan, session.Plan, StringComparison.Ordinal) &&
                    (!stars || (TelegramStarsInvoiceMetadata.ExpiresAt(savedCheckout) > dateTimeProvider.GetUtcNow() &&
                        TelegramStarsInvoiceMetadata.TryReadPeriod(savedCheckout.ProviderMetadataJson, out int savedPeriod) &&
                        savedPeriod == (session.SubscriptionPeriodSeconds ?? TelegramStarsInvoiceMetadata.ProductionPeriodSeconds)));
                result = matches ? Result.Success(WithReplayLimit(session, savedCheckout))
                    : Result.Failure<BillingCheckoutSessionModel>(BillingErrors.CheckoutAlreadyInProgress);
                return;
            }
            if (current is null) {
                current = BillingSubscription.CreatePending(
                    userId,
                    billingProvider.Provider,
                    session.CustomerId,
                    session.PriceId,
                    session.Plan);
                await billingSubscriptionRepository.AddAsync(current, token);
            } else {
                current.UpdateCheckoutContext(
                    billingProvider.Provider,
                    session.CustomerId,
                    session.PriceId,
                    session.Plan);
                await billingSubscriptionRepository.UpdateAsync(current, token);
            }
            BillingPayment invoice = await AddCheckoutPaymentAsync(current, billingProvider.Provider, session, token);
            result = Result.Success(WithReplayLimit(session, invoice));
        }, commit.Token);
        return result;
    }

    private async Task<Result<BillingCheckoutSessionModel>> ResumeStarsCheckoutAsync(UserId userId, long payerId,
        string plan, CheckoutVersion? originalVersion, CancellationToken cancellationToken) {
        var result = Result.Failure<BillingCheckoutSessionModel>(BillingErrors.CheckoutAlreadyInProgress);
        await transactionRunner.ExecuteSerializedAsync(BillingOperationLockKeys.ForUser(userId.Value), async token => {
            Result<UserBillingProfileModel> user = await billingUserContextService.Send(new GetUserBillingProfileQuery(userId), token);
            if (user.IsFailure) {
                result = Result.Failure<BillingCheckoutSessionModel>(user.Error);
                return;
            }
            if (user.Value.TelegramUserId != payerId) {
                result = Result.Failure<BillingCheckoutSessionModel>(BillingErrors.TelegramNotLinked);
                return;
            }
            BillingSubscription? current = await billingSubscriptionRepository.GetByUserIdAsync(userId, token);
            DateTime now = dateTimeProvider.GetUtcNow().UtcDateTime;
            if (IsCheckoutBlocked(user.Value, current, now)) {
                result = Result.Failure<BillingCheckoutSessionModel>(BillingErrors.SubscriptionAlreadyActive);
                return;
            }
            if (current is not { Provider: BillingProviderNames.TelegramStars, ExternalSubscriptionId: null, ExternalPriceId: not null } ||
                !IsCheckoutInProgress(current, now) || CaptureVersion(current) != originalVersion ||
                !string.Equals(current.Plan, plan, StringComparison.Ordinal) || await HasUnsettledPaymentAsync(current, token)) {
                return;
            }
            BillingPayment? order = await billingPaymentRepository.GetLatestCheckoutAsync(userId, current.TypedId, BillingProviderNames.TelegramStars, token);
            string customer = payerId.ToString(CultureInfo.InvariantCulture) + ":" + userId.Value.ToString("N", CultureInfo.InvariantCulture);
            if (order is null || order.UserId != userId || order.BillingSubscriptionId != current.Id ||
                order.Kind is not BillingPaymentKinds.Checkout || order.Status is not BillingSubscription.PendingCheckoutStatus ||
                TelegramStarsInvoiceMetadata.ExpiresAt(order).UtcDateTime <= now || order.Currency is not "XTR" ||
                order.Amount is not (> 0 and <= 10000) || decimal.Truncate(order.Amount.Value) != order.Amount ||
                !string.Equals(order.ExternalCustomerId, customer, StringComparison.Ordinal) ||
                !string.Equals(current.ExternalCustomerId, customer, StringComparison.Ordinal) ||
                !string.Equals(order.ExternalPriceId, current.ExternalPriceId, StringComparison.Ordinal) ||
                !string.Equals(order.Plan, plan, StringComparison.Ordinal) ||
                !TelegramStarsInvoiceMetadata.TryReadPeriod(order.ProviderMetadataJson, out int period) ||
                !TelegramStarsInvoiceMetadata.TryReadInvoiceUrl(order.ProviderMetadataJson, out string url)) {
                return;
            }
            // Reopening the original contract is read-only: never extend its approval window or create another invoice.
            result = Result.Success(WithReplayLimit(new BillingCheckoutSessionModel(order.ExternalPaymentId, url, customer,
                current.ExternalPriceId, plan, order.Amount, order.Currency, period), order));
        }, cancellationToken);
        return result;
    }

    private async Task<bool> HasUnsettledPaymentAsync(BillingSubscription? subscription, CancellationToken cancellationToken) {
        if (subscription is { Provider: BillingProviderNames.Stripe or BillingProviderNames.Paddle }) {
            return await inbox.HasPendingActivationAsync(subscription.Provider, subscription.ExternalCustomerId, cancellationToken);
        }
        if (subscription is { Provider: BillingProviderNames.TelegramStars }) {
            // The invoice lifetime limits approval only. A reservation lasts until its outcome is known.
            return subscription is { Status: BillingSubscription.PendingCheckoutStatus, ExternalSubscriptionId: not null } ||
                TelegramStarsBillingState.IsRefundCancellationPending(subscription.ProviderMetadataJson) ||
                await billingSubscriptionRepository.HasUnresolvedRefundAsync(
                    subscription.UserId, TelegramStarsBillingState.RefundCancellationPending, cancellationToken);
        }
        if (subscription is not { Provider: BillingProviderNames.YooKassa }) {
            return false;
        }
        if (subscription.RenewalAttemptKey is not null) {
            return true;
        }
        if (subscription.ExternalSubscriptionId is not { } paymentId) {
            return false;
        }
        BillingPayment? payment = await billingPaymentRepository.GetByExternalPaymentIdAsync(
            subscription.Provider, paymentId, cancellationToken);
        return payment is { Kind: BillingPaymentKinds.Renewal, Status: "pending" or "past_due" };
    }

    private sealed record CheckoutVersion(Guid Id, string Provider, string Status, DateTime? Modified,
        string? EventId, DateTime? Synced, DateTime? Occurred);

    private static CheckoutVersion? CaptureVersion(BillingSubscription? subscription) =>
        subscription is null ? null : new(subscription.Id, subscription.Provider, subscription.Status, subscription.ModifiedOnUtc,
            subscription.LastWebhookEventId, subscription.LastSyncedAtUtc, subscription.LastWebhookOccurredAtUtc);

    private Task<Result<UserId>> ResolveUserIdAsync(
        CreateCheckoutSessionCommand command,
        CancellationToken cancellationToken) =>
        BillingCurrentUserAccessResolver.ResolveAsync(command.UserId, billingUserContextService, cancellationToken);

    private IBillingProviderGateway? ResolveBillingProvider(string? provider) {
        string? normalizedProvider = provider?.Trim();
        return string.IsNullOrWhiteSpace(normalizedProvider)
            ? billingProviderGatewayAccessor.GetActiveProvider()
            : billingProviderGatewayAccessor.GetProviderOrDefault(normalizedProvider);
    }

    private static string ResolveIdempotencyKey(string? idempotencyKey, UserId userId, string plan) {
        if (!string.IsNullOrWhiteSpace(idempotencyKey)) {
            return idempotencyKey.Trim();
        }

        byte[] fallbackHash = SHA256.HashData(Encoding.UTF8.GetBytes($"{userId.Value:N}:{plan}"));
        return $"checkout-{Convert.ToHexString(fallbackHash).ToLowerInvariant()}";
    }

    private static bool IsCheckoutBlocked(UserBillingProfileModel user, BillingSubscription? subscription, DateTime nowUtc) =>
        BillingPremiumRolePolicy.HasEffectiveRole(user.HasPaidPremium, user.PremiumAccessEndsAtUtc, nowUtc) ||
        user.ManualPremiumEndsAtUtc > nowUtc || subscription?.Status is "paused" ||
        (subscription is not null && BillingCheckoutAvailability.AwaitingStarsRenewal(subscription.Provider,
            subscription.ExternalSubscriptionId, subscription.CancelAtPeriodEnd, subscription.Status)) ||
        BillingPremiumAccessPolicy.GrantsPremiumAccess(subscription?.Status, subscription?.CurrentPeriodEndUtc, nowUtc, subscription?.Provider);

    private static bool IsCheckoutInProgress(BillingSubscription? subscription, DateTime nowUtc) =>
        BillingCheckoutAvailability.PendingUntil(subscription?.Status, subscription?.ModifiedOnUtc ?? subscription?.CreatedOnUtc, nowUtc) is not null;

    private static BillingCheckoutSessionModel WithReplayLimit(BillingCheckoutSessionModel session, BillingPayment order) =>
        order.Provider is BillingProviderNames.TelegramStars
            ? session with { ReplayUntilUtc = TelegramStarsInvoiceMetadata.ExpiresAt(order) }
            : session;

    private Task<BillingPayment> AddCheckoutPaymentAsync(
        BillingSubscription subscription,
        string provider,
        BillingCheckoutSessionModel session,
        CancellationToken cancellationToken) {
        var payment = BillingPayment.CreateWithFinancials(
            userId: subscription.UserId,
            billingSubscriptionId: subscription.TypedId,
            provider: provider,
            externalPaymentId: session.SessionId,
            externalCustomerId: session.CustomerId,
            externalSubscriptionId: null,
            externalPaymentMethodId: null,
            externalPriceId: session.PriceId,
            plan: session.Plan,
            status: BillingSubscription.PendingCheckoutStatus,
            kind: BillingPaymentKinds.Checkout,
            financials: BillingPaymentFinancials.FromFields(
            amount: session.Amount,
            currency: session.Currency,
            tax: null,
            fee: null,
            earnings: null,
            payoutCurrency: null,
            payoutEarnings: null),
            currentPeriodStartUtc: null,
            currentPeriodEndUtc: null,
            webhookEventId: null,
            providerMetadataJson: provider is BillingProviderNames.TelegramStars
                ? TelegramStarsInvoiceMetadata.Serialize(session.SubscriptionPeriodSeconds, session.Url) : null,
            occurredAtUtc: null);
        return billingPaymentRepository.AddAsync(payment, cancellationToken);
    }
}

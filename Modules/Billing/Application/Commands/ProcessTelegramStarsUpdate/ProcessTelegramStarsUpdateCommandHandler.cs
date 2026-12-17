using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Common;
using FoodDiary.Modules.Billing.Domain.Enums;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Billing.Domain.ValueObjects;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfileIncludingDeleted;
using FoodDiary.Results;

namespace FoodDiary.Modules.Billing.Application.Commands.ProcessTelegramStarsUpdate;

public sealed class ProcessTelegramStarsUpdateCommandHandler(IBillingPaymentWriteRepository payments,
    IBillingSubscriptionWriteRepository subscriptions, IBillingWebhookEventWriteRepository events,
    IBillingTransactionRunner transactions, ISender sender, BillingAccessService access,
    IBillingPublicConfigProvider config, BillingCancellationRecorder cancellations, TimeProvider clock)
    : IRequestHandler<ProcessTelegramStarsUpdateCommand, Result<TelegramStarsUpdateResultModel>> {
    private const string Provider = BillingProviderNames.TelegramStars;

    public async Task<Result<TelegramStarsUpdateResultModel>> Handle(ProcessTelegramStarsUpdateCommand request, CancellationToken cancellationToken) {
        TelegramStarsUpdateModel update = request.Update;
        if (update.UpdateId < 0 || update.TelegramUserId <= 0 || string.IsNullOrWhiteSpace(update.InvoicePayload) ||
            update.InvoicePayload.Length > 128 || update.PaymentChargeId?.Length > 255 || update.Currency?.Length > 3 ||
            update.SubscriptionState?.Length > 32 || update.Kind is not ("pre_checkout" or "payment" or "refund" or "subscription")) {
            return Failure("Invalid Telegram payment update.");
        }
        BillingPayment? before = await payments.GetByExternalPaymentIdAsync(Provider, update.InvoicePayload, cancellationToken);
        if (update.Kind is "pre_checkout" && before is not { Kind: BillingPaymentKinds.Checkout }) {
            return Reject();
        }
        string eventId = "stars-update:" + update.UpdateId.ToString(CultureInfo.InvariantCulture);
        string key = before is { Kind: BillingPaymentKinds.Checkout } ? BillingOperationLockKeys.ForUser(before.UserId.Value) : eventId;
        var result = Result.Failure<TelegramStarsUpdateResultModel>(BillingErrors.WebhookProcessingFailed);
        try {
            await transactions.ExecuteSerializedAsync(key, async token => {
                BillingPayment? order = before is { Kind: BillingPaymentKinds.Checkout }
                    ? await payments.GetByExternalPaymentIdAsync(Provider, update.InvoicePayload, token) : null;
                if (before is { Kind: BillingPaymentKinds.Checkout } && order is not null && order.UserId != before.UserId) {
                    throw new InvalidOperationException("Telegram invoice changed during processing.");
                }
                result = await ApplyAsync(update, order, eventId, token);
            }, cancellationToken);
        } catch (BillingWebhookEventAlreadyProcessedException conflict) when (
            string.Equals(conflict.Provider, Provider, StringComparison.Ordinal) && string.Equals(conflict.EventId, eventId, StringComparison.Ordinal)) {
            // A concurrent insert under another serialization key may have stored a rejection.
            // Only the committed matching receipt permits acknowledgement.
            BillingWebhookEvent? winner = await events.FindByEventIdAsync(Provider, eventId, cancellationToken);
            if (winner is null || !Matches(winner, update)) {
                throw;
            }
            return winner.ProcessingState is BillingWebhookProcessingState.Processed
                ? Result.Success(TelegramStarsUpdateResultModel.UpdateProcessed) : Quarantined();
        }
        return result;
    }

    private async Task<Result<TelegramStarsUpdateResultModel>> ApplyAsync(
        TelegramStarsUpdateModel update, BillingPayment? order, string eventId, CancellationToken token) {
        BillingWebhookEvent? receipt = update.Kind is "pre_checkout" ? null : await events.FindByEventIdAsync(Provider, eventId, token);
        if (receipt is { ProcessingState: BillingWebhookProcessingState.Failed }) {
            receipt = await events.GetByIdForUpdateAsync(receipt.TypedId, token)
                ?? throw new InvalidOperationException("Telegram receipt no longer exists.");
        }
        if (receipt is not null && !Matches(receipt, update)) {
            return Failure("Telegram update conflicts with the stored receipt.");
        }
        // The invoice can disappear after account cleanup. Only a full, versioned match
        // authorizes replay without it. With an invoice, keep the first-charge repair path.
        if (order is null && receipt is { ProcessingState: BillingWebhookProcessingState.Processed } &&
            string.Equals(receipt.ExternalObjectId, ReceiptKey(update), StringComparison.Ordinal)) {
            return Result.Success(TelegramStarsUpdateResultModel.UpdateProcessed);
        }

        DateTime now = clock.GetUtcNow().UtcDateTime;
        Result<TelegramStarsUpdateResultModel> result = order is { Kind: BillingPaymentKinds.Checkout }
            ? await ApplyInvoiceAsync(update, order, eventId, receipt, now, token)
            : Failure("Unknown Telegram invoice.");
        if (update.Kind is "pre_checkout" || receipt?.ProcessingState is BillingWebhookProcessingState.Processed) {
            return result;
        }
        if (result.IsFailure) {
            // Only deterministic application rejections can acknowledge intake. A storage
            // exception escapes the transaction and every other failure must remain retryable.
            if (result.Error is not { Kind: ErrorKind.Validation, Code: "Billing.WebhookValidationFailed" }) {
                return result;
            }
            if (receipt is null) {
                await events.AddAsync(BillingWebhookEvent.CreateQuarantined(Provider, eventId, "stars." + update.Kind,
                    update.PaymentChargeId ?? update.InvoicePayload, now, JsonSerializer.Serialize(update), result.Error.Message), token);
            }
            return Quarantined();
        }
        if (receipt is null) {
            await events.AddAsync(BillingWebhookEvent.CreateProcessed(Provider, eventId, "stars." + update.Kind,
                ReceiptKey(update), now, payloadJson: null), token);
        } else {
            receipt.ResolveQuarantine(now, ReceiptKey(update));
            await events.UpdateAsync(receipt, token);
        }
        return result;
    }

    private static bool HasFingerprint(BillingWebhookEvent receipt) =>
        receipt.ExternalObjectId?.StartsWith("stars-v1:", StringComparison.Ordinal) is true;

    private static bool Matches(BillingWebhookEvent receipt, TelegramStarsUpdateModel update) =>
        string.Equals(receipt.EventType, "stars." + update.Kind, StringComparison.Ordinal) &&
        receipt.ProcessingState switch {
            BillingWebhookProcessingState.Processed => HasFingerprint(receipt)
                ? string.Equals(receipt.ExternalObjectId, ReceiptKey(update), StringComparison.Ordinal)
                : string.Equals(receipt.ExternalObjectId, update.PaymentChargeId ?? update.InvoicePayload, StringComparison.Ordinal),
            BillingWebhookProcessingState.Failed => receipt.AttemptCount == BillingWebhookEvent.MaximumAttempts &&
                receipt.ParsedEventJson is { } json && JsonSerializer.Deserialize<TelegramStarsUpdateModel>(json) == update,
            _ => false,
        };

    private static string ReceiptKey(TelegramStarsUpdateModel update) {
        // Freeze the field order independently of DTO property order and serializer naming policy.
        byte[] canonical = JsonSerializer.SerializeToUtf8Bytes(new object?[] {
            update.UpdateId, update.TelegramUserId, update.Kind, update.InvoicePayload, update.Currency, update.TotalAmount,
            update.PaymentChargeId, update.SubscriptionExpirationUtc, update.PaymentOccurredAtUtc,
            update.IsRecurring, update.IsFirstRecurring, update.SubscriptionState,
        });
        return "stars-v1:" + Convert.ToHexStringLower(SHA256.HashData(canonical));
    }

    private async Task<Result<TelegramStarsUpdateResultModel>> ApplyInvoiceAsync(
        TelegramStarsUpdateModel update, BillingPayment order, string eventId, BillingWebhookEvent? receipt, DateTime now, CancellationToken token) {
        string customerId = update.TelegramUserId.ToString(CultureInfo.InvariantCulture) + ":" + order.UserId.Value.ToString("N", CultureInfo.InvariantCulture);
        if (!string.Equals(order.ExternalCustomerId, customerId, StringComparison.Ordinal)) {
            return update.Kind is "pre_checkout" ? Reject() : Failure("Telegram invoice owner mismatch.");
        }
        BillingSubscription? current = await subscriptions.GetByUserIdAsync(order.UserId, token);
        UserBillingProfileModel? user = await sender.Send(new GetUserBillingProfileIncludingDeletedQuery(order.UserId), token);
        if (update.Kind is "pre_checkout") {
            return await ApproveAsync(update, order, current, user, eventId, now, token);
        }
        bool ownsCurrent = current is { Provider: Provider } && string.Equals(current.ExternalSubscriptionId, update.InvoicePayload, StringComparison.Ordinal);
        bool duplicate = receipt?.ProcessingState is BillingWebhookProcessingState.Processed;
        if (duplicate && (HasFingerprint(receipt!) || update.Kind is not ("payment" or "refund"))) {
            if (ownsCurrent && current is not null && update.Kind is "payment" && update.IsFirstRecurring &&
                update.PaymentChargeId is { Length: > 0 and <= 255 } charge &&
                !string.Equals(current.ExternalPaymentMethodId, charge, StringComparison.Ordinal)) {
                BillingPayment? saved = await payments.GetByExternalPaymentIdAsync(Provider, charge, token);
                await RestoreFirstChargeAsync(current, saved, user, now, token);
            }
            return Result.Success(TelegramStarsUpdateResultModel.UpdateProcessed);
        }
        if (update.Kind is "payment" or "refund") {
            if (update.Currency is not "XTR" || update.TotalAmount is not > 0 || update.TotalAmount != order.Amount ||
                string.IsNullOrWhiteSpace(update.PaymentChargeId) || update.PaymentOccurredAtUtc is not { Kind: DateTimeKind.Utc }) {
                return Failure("Invalid Telegram payment observation.");
            }
            return await RecordPaymentAsync(update, order, ownsCurrent ? current : null, user, eventId, now, duplicate, token);
        }
        if (ownsCurrent && current is not null) {
            if (!TelegramStarsInvoiceMetadata.TryReadCursor(order.ProviderMetadataJson, out TelegramStarsInvoiceMetadata.StateCursor? cursor)) {
                return Failure("Invalid saved Telegram subscription cursor.");
            }
            cursor ??= TelegramStarsInvoiceMetadata.StateCursor.FromLegacySubscription(current);
            if (cursor?.Accepts(update.UpdateId, now) is not false) {
                if (update.SubscriptionState is not ("canceled" or "active" or "failed")) {
                    return Failure("Unknown Telegram subscription state.");
                }
                // Only a newer confirmed charge can reopen a refunded period.
                if (current.Status is not ("refunded" or "canceled")) {
                    Apply(current, update.SubscriptionState is "failed" ? "past_due" : current.Status,
                        current.CurrentPeriodStartUtc, current.CurrentPeriodEndUtc,
                        update.SubscriptionState is "canceled" || (update.SubscriptionState is "failed" && current.CancelAtPeriodEnd),
                        current.ExternalPaymentMethodId, eventId, now);
                    await subscriptions.UpdateAsync(current, token);
                    await SynchronizeAccessAsync(current, user, token);
                }
                await SaveCursorAsync(order, new TelegramStarsInvoiceMetadata.StateCursor(update.UpdateId, now), now, token);
            }
        }
        return Result.Success(TelegramStarsUpdateResultModel.UpdateProcessed);
    }

    private static Result<TelegramStarsUpdateResultModel> Quarantined() =>
        Result.Failure<TelegramStarsUpdateResultModel>(BillingErrors.TelegramUpdateQuarantined);

    private async Task<Result<TelegramStarsUpdateResultModel>> ApproveAsync(TelegramStarsUpdateModel update, BillingPayment order,
        BillingSubscription? current, UserBillingProfileModel? user, string eventId, DateTime now, CancellationToken token) {
        if (!TelegramStarsInvoiceMetadata.TryReadPeriod(order.ProviderMetadataJson, out _) ||
            user is not { IsActive: true, IsDeleted: false } || user.TelegramUserId != update.TelegramUserId || user.HasPaidPremium ||
            current is not { Provider: Provider, Status: BillingSubscription.PendingCheckoutStatus } ||
            (current.ExternalSubscriptionId is { } selected && !string.Equals(selected, update.InvoicePayload, StringComparison.Ordinal)) ||
            (current.ExternalSubscriptionId is not null && !string.Equals(current.LastWebhookEventId, eventId, StringComparison.Ordinal)) ||
            TelegramStarsInvoiceMetadata.ExpiresAt(order).UtcDateTime <= now || update.Currency is not "XTR" || order.Currency is not "XTR" ||
            update.TotalAmount is not > 0 || update.TotalAmount != order.Amount ||
            !config.GetPublicConfig().AvailableProviders.Contains(Provider, StringComparer.OrdinalIgnoreCase)) {
            return Reject();
        }
        if (current.ExternalSubscriptionId is null) {
            await SaveCursorAsync(order, new TelegramStarsInvoiceMetadata.StateCursor(update.UpdateId, now), now, token);
        }
        // Reserve exactly one invoice under the same per-user lock used by checkout and payments.
        current.ApplyProviderSnapshot(Provider, update.InvoicePayload, externalPaymentMethodId: null, order.ExternalPriceId, "monthly",
            BillingSubscription.PendingCheckoutStatus, currentPeriodStartUtc: null, currentPeriodEndUtc: null, cancelAtPeriodEnd: false, canceledAtUtc: null, trialStartUtc: null, trialEndUtc: null, eventId, now, webhookOccurredAtUtc: now);
        await subscriptions.UpdateAsync(current, token);
        return Result.Success(TelegramStarsUpdateResultModel.CheckoutAccepted);
    }

    private async Task<Result<TelegramStarsUpdateResultModel>> RecordPaymentAsync(TelegramStarsUpdateModel update, BillingPayment order,
        BillingSubscription? current, UserBillingProfileModel? user, string eventId, DateTime now, bool duplicate, CancellationToken token) {
        if (!TelegramStarsInvoiceMetadata.TryReadPeriod(order.ProviderMetadataJson, out int periodSeconds)) {
            return Failure("Invalid saved Telegram subscription period.");
        }
        string charge = update.PaymentChargeId!;
        string refundId = BillingPayment.StarsRefundId(charge);
        BillingPayment? original = await payments.GetByExternalPaymentIdAsync(Provider, charge, token);
        BillingPayment? refund = await payments.GetByExternalPaymentIdAsync(Provider, refundId, token);
        if (!string.Equals(charge, charge.Trim(), StringComparison.Ordinal) ||
            (original is not null && (original.Kind is not (BillingPaymentKinds.Transaction or BillingPaymentKinds.Renewal) ||
                !BelongsToInvoice(original, order) || original.CurrentPeriodStartUtc is null || original.CurrentPeriodEndUtc is null)) ||
            (refund is not null && (refund.Kind is not BillingPaymentKinds.Refund || !BelongsToInvoice(refund, order)))) {
            return Failure("Telegram charge conflicts with the saved invoice.");
        }

        bool isRefund = update.Kind is "refund";
        if ((isRefund ? refund : original) is null) {
            // An old receipt can help reconcile existing rows. It cannot attest to a missing charge or refund.
            if (duplicate) {
                return Result.Success(TelegramStarsUpdateResultModel.UpdateProcessed);
            }
            DateTime? end = isRefund ? original?.CurrentPeriodEndUtc : update.SubscriptionExpirationUtc;
            if (!isRefund && (!update.IsRecurring || end is not { Kind: DateTimeKind.Utc } ||
                end <= DateTime.UnixEpoch.AddSeconds(periodSeconds) || end <= update.PaymentOccurredAtUtc)) {
                return Failure("A confirmed recurring payment and expiration are required.");
            }
            string transactionKind = update.IsFirstRecurring ? BillingPaymentKinds.Transaction : BillingPaymentKinds.Renewal;
            var payment = BillingPayment.CreateWithFinancials(order.UserId, order.SubscriptionReference, Provider, isRefund ? refundId : charge,
                order.ExternalCustomerId, update.InvoicePayload, externalPaymentMethodId: null, order.ExternalPriceId, "monthly",
                isRefund ? "refunded" : "active", isRefund ? BillingPaymentKinds.Refund : transactionKind,
                BillingPaymentFinancials.FromFields(isRefund ? -update.TotalAmount : update.TotalAmount, "XTR"),
                isRefund ? original?.CurrentPeriodStartUtc : end?.AddSeconds(-periodSeconds), end, eventId,
                providerMetadataJson: null, update.PaymentOccurredAtUtc);
            await payments.AddAsync(payment, token);
            if (isRefund) {
                refund = payment;
            } else {
                original = payment;
            }
        } else if (original is null || refund is not { CurrentPeriodEndUtc: null }) {
            // Do not re-arm a completed cancellation. An unmatched legacy pair can still be repaired below.
            if (current is not null && !isRefund && update.IsFirstRecurring) {
                await RestoreFirstChargeAsync(current, original, user, now, token);
            }
            return Result.Success(TelegramStarsUpdateResultModel.UpdateProcessed);
        }
        // A refund alone establishes neither the paid period nor the first recurring charge.
        if (original is null) {
            return Result.Success(TelegramStarsUpdateResultModel.UpdateProcessed);
        }
        if (refund is { CurrentPeriodEndUtc: null }) {
            refund.CompleteStarsRefundPeriod(original, now);
            await payments.UpdateAsync(refund, token);
        }
        if (current is null) {
            return Result.Success(TelegramStarsUpdateResultModel.UpdateProcessed);
        }
        // A legacy invoice has no independent cursor yet. Preserve its previous ordering floor before a
        // financial observation overwrites LastWebhookEventId, including an out-of-order renewal.
        if (TelegramStarsInvoiceMetadata.TryReadCursor(order.ProviderMetadataJson, out TelegramStarsInvoiceMetadata.StateCursor? cursor) && cursor is null &&
            TelegramStarsInvoiceMetadata.StateCursor.FromLegacySubscription(current) is { } legacy) {
            await SaveCursorAsync(order, legacy, now, token);
        }
        await RestoreFirstChargeAsync(current, original, user, now, token);
        DateTime latest = current.CurrentPeriodEndUtc ?? DateTime.MinValue;
        if (refund is null && original.CurrentPeriodEndUtc > latest) {
            // A newer paid period supersedes any unsubmitted refund cancellation for an older period.
            Apply(current, "active", original.CurrentPeriodStartUtc, original.CurrentPeriodEndUtc, current.CancelAtPeriodEnd,
                current.ExternalPaymentMethodId, eventId, now, clearRefundIntent: true);
        } else if (refund is not null && original.CurrentPeriodEndUtc >= latest) {
            Apply(current, "refunded", original.CurrentPeriodStartUtc, original.CurrentPeriodEndUtc, current.CancelAtPeriodEnd,
                current.ExternalPaymentMethodId, refund.WebhookEventId ?? eventId, now, TelegramStarsBillingState.RefundCancellationPending);
        } else {
            return Result.Success(TelegramStarsUpdateResultModel.UpdateProcessed);
        }
        await subscriptions.UpdateAsync(current, token);
        await SynchronizeAccessAsync(current, user, token);
        return Result.Success(TelegramStarsUpdateResultModel.UpdateProcessed);
    }

    private static bool BelongsToInvoice(BillingPayment payment, BillingPayment order) =>
        payment.UserId == order.UserId && payment.BillingSubscriptionId == order.BillingSubscriptionId &&
        string.Equals(payment.ExternalCustomerId, order.ExternalCustomerId, StringComparison.Ordinal) &&
        string.Equals(payment.ExternalSubscriptionId, order.ExternalPaymentId, StringComparison.Ordinal);

    private async Task RestoreFirstChargeAsync(BillingSubscription current, BillingPayment? payment,
        UserBillingProfileModel? user, DateTime now, CancellationToken token) {
        if (payment is not { Kind: BillingPaymentKinds.Transaction } ||
            string.Equals(current.ExternalPaymentMethodId, payment.ExternalPaymentId, StringComparison.Ordinal)) {
            return;
        }
        BillingPayment? previous = current.ExternalPaymentMethodId is { } saved
            ? await payments.GetByExternalPaymentIdAsync(Provider, saved, token) : null;
        if (!current.TryRememberFirstStarsCharge(payment, previous, now)) {
            return;
        }
        await subscriptions.UpdateAsync(current, token);
        // Before the ordering fix an early refund could leave the renewal in the agreement field.
        // Repair its unmatched pair from the ledger without reopening a completed cancellation.
        if (previous is not { CurrentPeriodStartUtc: not null, CurrentPeriodEndUtc: { } end }) {
            return;
        }
        BillingPayment? refund = await payments.GetByExternalPaymentIdAsync(Provider, BillingPayment.StarsRefundId(previous.ExternalPaymentId), token);
        if (refund is not { Kind: BillingPaymentKinds.Refund, CurrentPeriodEndUtc: null, WebhookEventId: { } eventId } ||
            !current.OwnsStarsPayment(refund)) {
            return;
        }
        refund.CompleteStarsRefundPeriod(previous, now);
        await payments.UpdateAsync(refund, token);
        if (current.Status is not "canceled" && end >= (current.CurrentPeriodEndUtc ?? DateTime.MinValue)) {
            Apply(current, "refunded", previous.CurrentPeriodStartUtc, end, current.CancelAtPeriodEnd,
                current.ExternalPaymentMethodId, eventId, now, TelegramStarsBillingState.RefundCancellationPending);
            await subscriptions.UpdateAsync(current, token);
            await SynchronizeAccessAsync(current, user, token);
        }
    }

    private async Task SynchronizeAccessAsync(BillingSubscription current, UserBillingProfileModel? user, CancellationToken token) {
        if (user is { IsActive: true, IsDeleted: false }) {
            await access.EnsurePremiumRoleAsync(user, current,
                access.ShouldHavePremiumAccess(current.Status, current.CurrentPeriodEndUtc, Provider), token);
        } else {
            await access.RevokeManagedPremiumRoleAsync(current, token);
        }
        await cancellations.SynchronizeAsync(current, "telegram", token);
    }

    private static void Apply(BillingSubscription current, string status, DateTime? start, DateTime? end,
        bool canceled, string? firstCharge, string eventId, DateTime now, string? metadata = null, bool clearRefundIntent = false) =>
        current.ApplyProviderSnapshot(Provider, current.ExternalSubscriptionId, firstCharge, current.ExternalPriceId, "monthly",
            status, start, end, canceled, status is "canceled" ? now : null, trialStartUtc: null, trialEndUtc: null,
            eventId, now, clearRefundIntent && TelegramStarsBillingState.IsRefundCancellationPending(current.ProviderMetadataJson)
                ? null : metadata ?? current.ProviderMetadataJson, webhookOccurredAtUtc: now);

    private Task SaveCursorAsync(BillingPayment order, TelegramStarsInvoiceMetadata.StateCursor cursor,
        DateTime now, CancellationToken token) {
        order.UpdateStarsInvoiceMetadata(TelegramStarsInvoiceMetadata.WithCursor(order.ProviderMetadataJson, cursor), now);
        return payments.UpdateAsync(order, token);
    }

    private static Result<TelegramStarsUpdateResultModel> Reject() => Result.Success<TelegramStarsUpdateResultModel>(
        new TelegramStarsUpdateResultModel.Rejected("This invoice is unavailable. Open FoodDiary and create a new checkout."));

    private static Result<TelegramStarsUpdateResultModel> Failure(string message) =>
        Result.Failure<TelegramStarsUpdateResultModel>(BillingErrors.WebhookValidationFailed(message));
}

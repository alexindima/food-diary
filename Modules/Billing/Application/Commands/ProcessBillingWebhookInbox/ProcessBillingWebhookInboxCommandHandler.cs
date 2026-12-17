using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Commands.ProcessQueuedBillingWebhook;
using FoodDiary.Modules.Billing.Application.Commands.RecoverStarsRefundCancellation;
using FoodDiary.Modules.Billing.Application.Common;
using FoodDiary.Modules.Billing.Contracts.Commands.ProcessBillingWebhookInbox;
using FoodDiary.Modules.Billing.Contracts.Models;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Billing.Application.Commands.ProcessBillingWebhookInbox;

public sealed class ProcessBillingWebhookInboxCommandHandler(
    IBillingWebhookEventWriteRepository events, ISender sender, IStarsRefundRecoveryReadRepository refunds)
    : IRequestHandler<ProcessBillingWebhookInboxCommand, BillingWebhookInboxRunResult> {
    public async Task<BillingWebhookInboxRunResult> Handle(ProcessBillingWebhookInboxCommand request, CancellationToken cancellationToken) {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(request.BatchSize, nameof(request));
        IReadOnlyList<BillingWebhookEvent> pending = await events.GetPendingAsync(request.BatchSize, cancellationToken);
        int processed = 0;
        int failed = 0;
        foreach (BillingWebhookEvent item in pending) {
            cancellationToken.ThrowIfCancellationRequested();
            Result result = await sender.Send(new ProcessQueuedBillingWebhookCommand(item.Id), cancellationToken);
            if (result.IsSuccess) {
                processed++;
            } else {
                failed++;
            }
        }
        // Refund revocation and its marker commit together. Poll the durable marker independently
        // of bot redelivery, including intents saved by earlier versions. Keep retries bounded.
        IReadOnlyList<UserId> pendingRefunds = await refunds.GetPendingStarsRefundsAsync(
            TelegramStarsBillingState.RefundCancellationPending, Math.Min(request.BatchSize, 3), cancellationToken);
        foreach (UserId userId in pendingRefunds) {
            cancellationToken.ThrowIfCancellationRequested();
            Result<Unit> recovered = await sender.Send(new RecoverStarsRefundCancellationCommand(userId), cancellationToken);
            if (recovered.IsSuccess) {
                processed++;
            } else {
                failed++;
            }
        }
        return new BillingWebhookInboxRunResult(processed, failed);
    }
}

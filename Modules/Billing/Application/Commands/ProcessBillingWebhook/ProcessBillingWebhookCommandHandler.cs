using System.Text.Json;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Mediator;
using FoodDiary.Results;
using FoodDiary.Modules.Billing.Domain.Entities;

namespace FoodDiary.Modules.Billing.Application.Commands.ProcessBillingWebhook;

public sealed class ProcessBillingWebhookCommandHandler(
    IBillingProviderGatewayAccessor billingProviderGatewayAccessor,
    IBillingWebhookEventWriteRepository billingWebhookEventRepository,
    IBillingTransactionRunner billingTransactionRunner,
    BillingWebhookEventProcessor processor,
    TimeProvider timeProvider)
    : IRequestHandler<ProcessBillingWebhookCommand, Result> {
    public async Task<Result> Handle(ProcessBillingWebhookCommand request, CancellationToken cancellationToken) {
        IBillingProviderGateway? billingProvider = billingProviderGatewayAccessor.GetProviderOrDefault(request.Provider);
        if (billingProvider is null) {
            return Result.Failure(BillingErrors.InvalidProvider(request.Provider));
        }

        Result<BillingWebhookEventModel?> webhookResult = await billingProvider.ParseWebhookEventAsync(
            request.Payload,
            request.SignatureHeader,
            cancellationToken);
        if (webhookResult.IsFailure) {
            return Result.Failure(webhookResult.Error);
        }

        BillingWebhookEventModel? webhookEvent = webhookResult.Value;
        if (webhookEvent is null) {
            return Result.Success();
        }

        Error? validationError = BillingWebhookEventValidator.Validate(billingProvider.Provider, webhookEvent);
        if (validationError is not null) {
            return Result.Failure(validationError);
        }

        if (await billingWebhookEventRepository.ExistsAsync(
            billingProvider.Provider,
            webhookEvent.EventId,
            cancellationToken)) {
            return Result.Success();
        }

        if (!request.QueueOnly) {
            return await processor.ProcessAsync(
                billingProvider.Provider,
                request.Payload,
                webhookEvent,
                inboxEvent: null,
                cancellationToken);
        }

        var inboxEvent = BillingWebhookEvent.CreateReceived(
            billingProvider.Provider,
            webhookEvent.EventId,
            webhookEvent.EventType,
            webhookEvent.GetExternalObjectId(),
            timeProvider.GetUtcNow().UtcDateTime,
            request.Payload,
            JsonSerializer.Serialize(webhookEvent));
        try {
            // Publish the accepted observation under the same owner lock used by checkout and inbox delivery.
            string ownerKey = await processor.GetSerializationKeyAsync(billingProvider.Provider, webhookEvent, cancellationToken);
            await billingTransactionRunner.ExecuteSerializedAsync(ownerKey,
                ct => billingWebhookEventRepository.AddAsync(inboxEvent, ct),
                cancellationToken);
        } catch (BillingWebhookEventAlreadyProcessedException) {
            return Result.Success();
        }

        return Result.Success();
    }
}

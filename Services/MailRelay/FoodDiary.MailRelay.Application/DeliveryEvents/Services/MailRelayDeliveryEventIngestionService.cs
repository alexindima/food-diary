namespace FoodDiary.MailRelay.Application.DeliveryEvents.Services;

public sealed class MailRelayDeliveryEventIngestionService(IMailRelayDeliveryEventWriter writer) {
    public async Task<Result<MailRelayDeliveryEventEntry>> IngestAsync(
        IngestMailEventRequest request,
        CancellationToken cancellationToken) {
        if (!MailRelayDeliveryEventType.TryNormalize(request.EventType, out string? eventType)) {
            return Result.Failure<MailRelayDeliveryEventEntry>(MailRelayErrors.InvalidDeliveryEventType());
        }

        IngestMailEventRequest normalizedRequest = request with { EventType = eventType };
        string? suppressionReason = MailRelaySuppressionPolicy.ShouldSuppress(eventType, request.Classification)
            ? request.Reason ?? MailRelaySuppressionPolicy.GetDefaultReason(eventType)
            : null;
        MailRelayDeliveryEventEntry deliveryEvent = await writer.RecordDeliveryEventAsync(normalizedRequest, suppressionReason, cancellationToken);
        return Result.Success(deliveryEvent);
    }

    public async Task<Result<IReadOnlyList<MailRelayDeliveryEventEntry>>> IngestManyAsync(
        IEnumerable<IngestMailEventRequest> requests,
        CancellationToken cancellationToken) {
        var result = new List<MailRelayDeliveryEventEntry>();
        foreach (IngestMailEventRequest request in requests) {
            Result<MailRelayDeliveryEventEntry> deliveryEvent = await IngestAsync(request, cancellationToken);
            if (deliveryEvent.IsFailure) {
                return Result.Failure<IReadOnlyList<MailRelayDeliveryEventEntry>>(deliveryEvent.Error!);
            }

            result.Add(deliveryEvent.Value);
        }

        return Result.Success<IReadOnlyList<MailRelayDeliveryEventEntry>>(result);
    }
}

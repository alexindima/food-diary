namespace FoodDiary.MailRelay.Application.Abstractions;

public interface IMailRelayDeliveryEventWriter {
    // Persist the event and its optional suppression together. Replays return the original without reapplying effects.
    Task<MailRelayDeliveryEventEntry> RecordDeliveryEventAsync(
        IngestMailEventRequest request,
        string? suppressionReason,
        CancellationToken cancellationToken);
}

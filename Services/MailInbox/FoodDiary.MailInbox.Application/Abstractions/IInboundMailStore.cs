using FoodDiary.MailInbox.Application.Messages.Models;
using FoodDiary.MailInbox.Domain.Messages;

namespace FoodDiary.MailInbox.Application.Abstractions;

public interface IInboundMailStore {
    Task<InboundMailUnreadSummary> GetUnreadSummaryAsync(string[] mailboxes, string[] excludeRecipients, CancellationToken cancellationToken) =>
        throw new NotSupportedException("Unread summary queries are not implemented.");

    Task<InboundMailMessagePage> GetMessagePageAsync(int page, int limit, string? recipient, string? category, bool? unread, CancellationToken cancellationToken, DateTimeOffset? fromUtc = null, DateTimeOffset? toUtc = null, string? search = null, string? fromAddress = null, Guid? id = null, IReadOnlyCollection<string>? excludeRecipients = null, string? sort = null) =>
        throw new NotSupportedException("Paged message queries are not implemented.");

    Task<InboundMailSaveResult> SaveAsync(InboundMailMessage message, CancellationToken cancellationToken);

    Task<InboundMailSaveResult> SaveAsync(
        InboundMailMessage message,
        InboundMailAdmission admission,
        CancellationToken cancellationToken) =>
        SaveAsync(message, cancellationToken);

    Task<IReadOnlyList<InboundMailMessageSummary>> GetMessagesAsync(int limit, CancellationToken cancellationToken);

    Task<IReadOnlyList<InboundMailMessageSummary>> GetFilteredMessagesAsync(
        int limit, string? recipient, string? category, bool? unread, CancellationToken cancellationToken) =>
        recipient is null && category is null && unread is null
            ? GetMessagesAsync(limit, cancellationToken)
            : throw new NotSupportedException("Filtered message queries are not implemented.");

    Task<InboundMailMessageDetails?> GetMessageDetailsAsync(Guid id, CancellationToken cancellationToken);

    Task<bool> MarkAsReadAsync(Guid id, DateTimeOffset readAtUtc, CancellationToken cancellationToken);

    Task<InboundMailRetentionResult> PurgeExpiredAsync(
        DateTimeOffset contentCutoffUtc,
        DateTimeOffset metadataCutoffUtc,
        int batchSize,
        CancellationToken cancellationToken);
}

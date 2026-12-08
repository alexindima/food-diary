using FoodDiary.MailInbox.Client.Models;

namespace FoodDiary.MailInbox.Client;

public interface IMailInboxClient {
    Task<InboundMailUnreadSummaryResponse> GetUnreadSummaryAsync(string[] mailboxes, string[] excludeRecipients, CancellationToken cancellationToken) =>
        throw new NotSupportedException("Unread summary queries are not implemented.");

    Task<InboundMailMessagePageResponse> GetMessagePageAsync(int page, int limit, string? recipient, string? category, bool? unread, CancellationToken cancellationToken, DateTimeOffset? fromUtc = null, DateTimeOffset? toUtc = null, string? search = null, string? fromAddress = null, Guid? id = null, IReadOnlyCollection<string>? excludeRecipients = null, string? sort = null) =>
        throw new NotSupportedException("Paged message queries are not implemented.");

    Task<IReadOnlyList<InboundMailMessageSummaryResponse>> GetMessagesAsync(
        int? limit,
        CancellationToken cancellationToken);

    Task<IReadOnlyList<InboundMailMessageSummaryResponse>> GetFilteredMessagesAsync(
        int? limit, string? recipient, string? category, bool? unread, CancellationToken cancellationToken) =>
        recipient is null && category is null && unread is null
            ? GetMessagesAsync(limit, cancellationToken)
            : throw new NotSupportedException("Filtered message queries are not implemented.");

    Task<InboundMailMessageDetailsResponse?> GetMessageAsync(
        Guid id,
        CancellationToken cancellationToken);

    Task<bool> MarkMessageReadAsync(
        Guid id,
        CancellationToken cancellationToken);
}

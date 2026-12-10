using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.MailInbox.Client;
using FoodDiary.MailInbox.Client.Models;

namespace FoodDiary.Modules.Admin.Infrastructure.Integrations.MailInbox;

internal sealed class MailInboxClientAdminMailInboxReader(IMailInboxClient mailInboxClient) : IAdminMailInboxReader {
    public async Task<AdminMailInboxUnreadSummaryModel> GetUnreadSummaryAsync(
        string[] mailboxes, string[] excludeRecipients, CancellationToken cancellationToken) {
        InboundMailUnreadSummaryResponse summary = await mailInboxClient.GetUnreadSummaryAsync(mailboxes, excludeRecipients, cancellationToken);
        return new AdminMailInboxUnreadSummaryModel(summary.TotalUnread, summary.CommonUnread, summary.ByMailbox);
    }

    public async Task<AdminMailInboxMessagePageModel> GetMessagePageAsync(int page, int limit, string? recipient, string? category, bool? unread, CancellationToken cancellationToken, DateTimeOffset? fromUtc = null, DateTimeOffset? toUtc = null, string? search = null, string? fromAddress = null, Guid? id = null, IReadOnlyCollection<string>? excludeRecipients = null, string? sort = null) {
        InboundMailMessagePageResponse result = await mailInboxClient.GetMessagePageAsync(page, limit, recipient, category, unread, cancellationToken, fromUtc, toUtc, search, fromAddress, id, excludeRecipients, sort);
        return new AdminMailInboxMessagePageModel(result.Items.Select(static message => message.ToModel()).ToList(), result.TotalItems, result.UnreadCount, result.ReadCount);
    }

    public Task<IReadOnlyList<AdminMailInboxMessageSummaryModel>> GetMessagesAsync(int limit, CancellationToken cancellationToken) =>
        GetFilteredMessagesAsync(limit, recipient: null, category: null, unread: null, cancellationToken);

    public async Task<IReadOnlyList<AdminMailInboxMessageSummaryModel>> GetFilteredMessagesAsync(
        int limit, string? recipient, string? category, bool? unread, CancellationToken cancellationToken) {
        IReadOnlyList<InboundMailMessageSummaryResponse> messages = recipient is null && category is null && unread is null
            ? await mailInboxClient.GetMessagesAsync(limit, cancellationToken)
            : await mailInboxClient.GetFilteredMessagesAsync(limit, recipient, category, unread, cancellationToken);
        return messages.Select(static message => message.ToModel()).ToList();
    }

    public async Task<AdminMailInboxMessageDetailsModel?> GetMessageAsync(
        Guid id,
        CancellationToken cancellationToken) {
        InboundMailMessageDetailsResponse? message = await mailInboxClient.GetMessageAsync(id, cancellationToken);
        return message?.ToModel();
    }

    public Task<bool> MarkMessageReadAsync(
        Guid id,
        CancellationToken cancellationToken) {
        return mailInboxClient.MarkMessageReadAsync(id, cancellationToken);
    }
}

file static class MailInboxClientAdminMailInboxMappings {
    public static AdminMailInboxMessageSummaryModel ToModel(this InboundMailMessageSummaryResponse response) {
        return new AdminMailInboxMessageSummaryModel(
            response.Id,
            response.FromAddress,
            response.ToRecipients,
            response.Subject,
            response.Category,
            response.Status,
            response.ReadAtUtc,
            response.ReceivedAtUtc,
            response.EnvelopeFromAddress,
            response.IsTrustedRelay);
    }

    public static AdminMailInboxMessageDetailsModel ToModel(this InboundMailMessageDetailsResponse response) {
        return new AdminMailInboxMessageDetailsModel(
            response.Id,
            response.MessageId,
            response.FromAddress,
            response.ToRecipients,
            response.Subject,
            response.TextBody,
            response.HtmlBody,
            response.RawMime,
            response.Category,
            response.Status,
            response.ReadAtUtc,
            response.ReceivedAtUtc,
            response.ContentPurgedAtUtc,
            response.DmarcReport?.ToModel(),
            response.EnvelopeFromAddress,
            response.IsTrustedRelay,
            AdminMailReplyAddress.Resolve(response));
    }

    private static AdminMailInboxDmarcReportModel ToModel(this DmarcReportResponse response) =>
        new(
            response.OrganizationName,
            response.ReportId,
            response.Domain,
            response.DateRangeStartUtc,
            response.DateRangeEndUtc,
            response.Records.Select(static record => record.ToModel()).ToArray(),
            response.IsSourceVerified);

    private static AdminMailInboxDmarcRecordModel ToModel(this DmarcReportRecordResponse response) =>
        new(
            response.SourceIp,
            response.Count,
            response.Disposition,
            response.Dkim,
            response.Spf,
            response.HeaderFrom,
            response.EnvelopeFrom,
            response.DkimDomain,
            response.DkimResult,
            response.SpfDomain,
            response.SpfResult);
}

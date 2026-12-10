namespace FoodDiary.Modules.Admin.Application.Abstractions.Models;

public sealed record AdminMailInboxMessageDetailsModel(
    Guid Id,
    string? MessageId,
    string? FromAddress,
    IReadOnlyList<string> ToRecipients,
    string? Subject,
    string? TextBody,
    string? HtmlBody,
    string? RawMime,
    string Category,
    string Status,
    DateTimeOffset? ReadAtUtc,
    DateTimeOffset ReceivedAtUtc,
    DateTimeOffset? ContentPurgedAtUtc,
    AdminMailInboxDmarcReportModel? DmarcReport = null,
    string? EnvelopeFromAddress = null,
    bool IsTrustedRelay = false,
    AdminMailReplyAddressModel? ReplyAddress = null);

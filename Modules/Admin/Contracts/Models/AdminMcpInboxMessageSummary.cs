namespace FoodDiary.Modules.Admin.Contracts.Models;

public sealed record AdminMcpInboxMessageSummary(
    Guid Id,
    string? FromAddress,
    IReadOnlyList<string> ToRecipients,
    string? Subject,
    string Category,
    DateTimeOffset ReceivedAtUtc,
    DateTimeOffset? ReadAtUtc);

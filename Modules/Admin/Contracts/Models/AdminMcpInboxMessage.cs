namespace FoodDiary.Modules.Admin.Contracts.Models;

public sealed record AdminMcpInboxMessage(
    AdminMcpInboxMessageSummary Summary,
    string? ReplyToAddress,
    DateTimeOffset? ContentPurgedAtUtc,
    string? TextBody,
    int? NextTextOffset);

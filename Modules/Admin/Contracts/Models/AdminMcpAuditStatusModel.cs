namespace FoodDiary.Modules.Admin.Contracts.Models;

public sealed record AdminMcpAuditStatusModel(
    bool IsConfigured,
    string? Status,
    DateTimeOffset? AuditedFromUtc,
    DateTimeOffset? AuditedToUtcExclusive,
    DateTimeOffset? CompletedAtUtc,
    DateTimeOffset? LastSuccessfulAtUtc,
    int? FindingCount,
    bool? IsStale);

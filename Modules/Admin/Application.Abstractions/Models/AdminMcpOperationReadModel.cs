using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Abstractions.Models;

public sealed record AdminMcpOperationReadModel(
    Guid Id,
    UserId TargetUserId,
    string? TargetEmail,
    bool TargetWasActive,
    long TargetSecurityVersion,
    DateTimeOffset? TargetManualPremiumEndsAtUtc,
    string Reason,
    DateTimeOffset? PremiumEndsAtUtc,
    DateTimeOffset ExpiresAtUtc,
    DateTimeOffset? AppliedAtUtc,
    bool IsStale);

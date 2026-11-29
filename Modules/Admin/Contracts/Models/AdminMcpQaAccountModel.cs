namespace FoodDiary.Modules.Admin.Contracts.Models;

public sealed record AdminMcpQaAccountModel(
    Guid OperationId,
    AdminMcpOperationStatus Status,
    string Email,
    Guid? UserId,
    DateTimeOffset ExpiresAtUtc,
    DateTimeOffset? AppliedAtUtc);

using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Abstractions.Models;

public sealed record AdminMcpQaAccountReadModel(
    Guid OperationId,
    string Email,
    UserId? UserId,
    DateTimeOffset ExpiresAtUtc,
    DateTimeOffset? AppliedAtUtc);

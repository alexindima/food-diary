using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Models;

public sealed record UserAdministrationStateModel(
    UserId UserId,
    string? Email,
    bool IsActive,
    bool IsOwner,
    long SecurityVersion,
    DateTimeOffset? ManualPremiumEndsAtUtc,
    bool HasAssignedPremium = false,
    DateTimeOffset? AssignedPremiumEndsAtUtc = null);

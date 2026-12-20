using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Application.Common;

public sealed record EmailLoginAccount(
    UserId Id,
    string? Language,
    long SecurityVersion,
    bool IsActive,
    bool IsDeleted,
    bool IsEmailConfirmed,
    bool MustChangePassword,
    bool HasAdministrativeAccess) {
    public bool IsEligible => IsActive && !IsDeleted && IsEmailConfirmed && !MustChangePassword && !HasAdministrativeAccess;
}

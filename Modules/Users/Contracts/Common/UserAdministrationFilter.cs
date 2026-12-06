using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Common;

public sealed record UserAdministrationFilter(
    DateOnly? RegisteredFrom = null,
    DateOnly? RegisteredTo = null,
    string? Role = null,
    bool? EmailConfirmed = null,
    DateOnly? LastLoginFrom = null,
    DateOnly? LastLoginTo = null,
    DateOnly? LastActiveFrom = null,
    DateOnly? LastActiveTo = null,
    IReadOnlyList<UserId>? IncludedUserIds = null,
    UserAdministrationSort Sort = UserAdministrationSort.RegisteredDescending);

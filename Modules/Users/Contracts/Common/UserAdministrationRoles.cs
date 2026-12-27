using FoodDiary.Modules.Users.Domain.Contracts.Enums;

namespace FoodDiary.Modules.Users.Contracts.Common;

public static class UserAdministrationRoles {
    public static bool IsAssignable(string? role) =>
        role?.Trim() is RoleNames.Admin or RoleNames.Premium or RoleNames.Support or RoleNames.Dietologist;

    // An editor may preserve an existing Owner. The command checks the current membership.
    public static bool IsValidForEdit(string? role) => role?.Trim() is RoleNames.Owner || IsAssignable(role);

    public static string[] Normalize(IEnumerable<string> roles) =>
        [.. roles.Where(role => !string.IsNullOrWhiteSpace(role)).Select(role => role.Trim()).Distinct(StringComparer.Ordinal)];
}

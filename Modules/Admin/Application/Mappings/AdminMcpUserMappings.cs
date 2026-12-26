using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Models;

namespace FoodDiary.Modules.Admin.Application.Mappings;

internal static class AdminMcpUserMappings {
    internal static AdminMcpUserModel ToMcpModel(this UserAdministrationStateModel user) =>
        new(user.UserId.Value, user.Email, user.IsActive, user.ManualPremiumEndsAtUtc);
}

using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Abstractions.Models;

public sealed record AdminUserPage(
    IReadOnlyList<UserAdminReadModel> Items,
    int TotalItems,
    IReadOnlyDictionary<UserId, AdminUserPremiumAccessReadModel> PremiumAccess);

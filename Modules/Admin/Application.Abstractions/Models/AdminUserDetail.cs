using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Abstractions.Models;

public sealed record AdminUserDetail(
    UserAdminReadModel User,
    IReadOnlyDictionary<UserId, AdminUserPremiumAccessReadModel> PremiumAccess,
    double? LatestWeightKg,
    DateTime? LatestWeightDate,
    AdminUserDiaryActivity DiaryActivity);

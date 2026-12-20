using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Domain.Entities;

public sealed class FeatureTester(UserId userId) {
    public UserId UserId { get; } = userId;
}

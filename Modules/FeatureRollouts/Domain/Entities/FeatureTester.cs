using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.FeatureRollouts.Domain.Entities;

public sealed class FeatureTester(UserId userId) {
    public UserId UserId { get; } = userId;
}

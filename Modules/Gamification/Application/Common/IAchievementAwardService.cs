using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Gamification.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Gamification.Application.Common;

public interface IAchievementAwardService : IWriteCapability {
    Task<IReadOnlyList<BadgeModel>> EvaluateAndGrantAsync(
        UserId userId,
        AchievementMetricSnapshot metrics,
        CancellationToken cancellationToken = default,
        DateTime? earnedAtUtc = null);
}

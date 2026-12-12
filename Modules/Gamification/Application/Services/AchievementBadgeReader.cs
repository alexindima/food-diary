using FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Common;
using FoodDiary.Modules.Gamification.Application.Common;
using FoodDiary.Modules.Gamification.Application.Models;
using FoodDiary.Modules.Gamification.Domain.Entities.Achievements;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Gamification.Application.Services;

// Eligibility is evaluated only by reconciliation. A display calendar cannot create permanent grants.
public sealed class AchievementBadgeReader(
    IUserAchievementStore achievementStore,
    IAchievementDefinitionStore definitionStore) : IAchievementBadgeReader {
    public async Task<IReadOnlyList<BadgeModel>> GetBadgesAsync(UserId userId, CancellationToken cancellationToken = default) {
        IReadOnlyList<UserAchievement> earned = await achievementStore.GetByUserIdAsync(userId, cancellationToken);
        var byKey = earned.ToDictionary(item => item.AchievementKey, StringComparer.Ordinal);
        IReadOnlyList<AchievementDefinition> definitions = await definitionStore.GetAllAsync(cancellationToken);
        return [.. definitions
            .Where(definition => definition.IsActive || byKey.ContainsKey(definition.Key))
            .Select(definition => byKey.TryGetValue(definition.Key, out UserAchievement? grant)
                ? GamificationCalculator.ToBadge(definition, isEarned: true) with { EarnedAtUtc = grant.EarnedAtUtc }
                : GamificationCalculator.ToBadge(definition, isEarned: false))];
    }
}

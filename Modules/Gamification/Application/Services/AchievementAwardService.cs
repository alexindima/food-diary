using FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Common;
using FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Models;
using FoodDiary.Modules.Gamification.Application.Common;
using FoodDiary.Modules.Gamification.Application.Models;
using FoodDiary.Modules.Gamification.Domain.Entities.Achievements;
using FoodDiary.Modules.Gamification.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Gamification.Application.Services;

public sealed class AchievementAwardService(
    IUserAchievementStore achievementStore,
    IAchievementDefinitionStore definitionStore,
    TimeProvider timeProvider) : IAchievementAwardService {
    public async Task<IReadOnlyList<BadgeModel>> EvaluateAndGrantAsync(
        UserId userId,
        AchievementMetricSnapshot metrics,
        CancellationToken cancellationToken = default,
        DateTime? earnedAtUtc = null) {
        IReadOnlyList<UserAchievement> existing = await achievementStore
            .GetByUserIdAsync(userId, cancellationToken);
        var existingKeys = existing
            .Select(achievement => achievement.AchievementKey)
            .ToHashSet(StringComparer.Ordinal);
        IReadOnlyList<AchievementDefinition> definitions = await definitionStore.GetAllAsync(cancellationToken);
        IReadOnlyList<AchievementDefinition> visibleDefinitions = definitions
            .Where(definition => definition.IsActive || existingKeys.Contains(definition.Key))
            .ToList();
        IReadOnlyList<BadgeModel> eligibility = GamificationCalculator.CalculateBadges(visibleDefinitions, metrics);
        DateTime normalizedEarnedAtUtc = earnedAtUtc ?? timeProvider.GetUtcNow().UtcDateTime;
        IReadOnlyDictionary<string, AchievementDefinition> definitionsByKey = visibleDefinitions
            .ToDictionary(definition => definition.Key, StringComparer.Ordinal);

        AchievementGrantModel[] missingGrants = [.. eligibility
            .Where(badge => definitionsByKey[badge.Key].IsActive && badge.IsEarned && !existingKeys.Contains(badge.Key))
            .Select(badge => {
                AchievementDefinition definition = definitionsByKey[badge.Key];
                AchievementTarget target = definition.GetTarget();
                int earnedValue = GamificationCalculator.GetTargetMetricValue(target, metrics);
                return new AchievementGrantModel(
                    badge.Key,
                    metrics.Milestones?.ResolveEarnedAtUtc(target, normalizedEarnedAtUtc) ?? normalizedEarnedAtUtc,
                    earnedValue,
                    definition.Version);
            })];

        IReadOnlyList<UserAchievement> persisted = missingGrants.Length == 0
            ? existing
            : await achievementStore.GrantMissingAsync(userId, missingGrants, cancellationToken);
        IReadOnlyDictionary<string, UserAchievement> persistedByKey = persisted
            .ToDictionary(achievement => achievement.AchievementKey, StringComparer.Ordinal);

        return eligibility
            .Select(badge => persistedByKey.TryGetValue(badge.Key, out UserAchievement? achievement)
                ? badge with {
                    IsEarned = true,
                    EarnedAtUtc = achievement.EarnedAtUtc,
                }
                : badge with { IsEarned = false })
            .ToList();
    }
}

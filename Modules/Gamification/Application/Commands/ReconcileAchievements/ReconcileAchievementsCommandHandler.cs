using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Mediator;
using FoodDiary.Modules.Gamification.Contracts.Commands.ReconcileAchievements;
using FoodDiary.Modules.Gamification.Application.Services;
using FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Common;
using FoodDiary.Modules.Gamification.Application.Common;
using FoodDiary.Modules.Gamification.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Gamification.Application.Commands.ReconcileAchievements;

public sealed class ReconcileAchievementsCommandHandler(
    ISender mealActivityReadService,
    IAchievementMetricReader achievementMetricReader,
    IAchievementAwardService achievementAwardService,
    IUserGamificationProfileReadService profiles,
    TimeProvider timeProvider) : IRequestHandler<ReconcileAchievementsCommand, DateTime?> {
    public async Task<DateTime?> Handle(ReconcileAchievementsCommand request, CancellationToken cancellationToken) {
        UserId userId = request.UserId;
        DateTime occurredAtUtc = request.OccurredAtUtc;
        Result<UserGamificationProfileModel> profile = await profiles.GetGamificationProfileAsync(userId, cancellationToken);
        if (profile.IsFailure) {
            // The account may have been retired while its evaluation was queued.
            return null;
        }

        var collector = new AchievementMetricCollector(
            mealActivityReadService, achievementMetricReader, userId, profile.Value.TimeZoneId, timeProvider.GetUtcNow().UtcDateTime);
        (AchievementMetricSnapshot snapshot, DateTime? nextEvaluationUtc) =
            await collector.ReadForAwardsAsync(occurredAtUtc, cancellationToken);
        await achievementAwardService.EvaluateAndGrantAsync(userId, snapshot, cancellationToken, occurredAtUtc);
        return nextEvaluationUtc;
    }
}

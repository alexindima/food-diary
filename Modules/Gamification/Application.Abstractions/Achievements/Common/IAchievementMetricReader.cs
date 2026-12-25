using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Common;

public interface IAchievementMetricReader {
    Task<int> GetCompletedAcademyArticleCountAsync(
        UserId userId,
        CancellationToken cancellationToken = default);

    Task<int> GetRecipeCountAsync(UserId userId, CancellationToken cancellationToken);

    // Distinct local calendar dates, newest first, including days awaiting scheduled evaluation.
    Task<IReadOnlyList<DateTime>> GetWaterDatesAsync(UserId userId, TimeZoneInfo timeZone, CancellationToken cancellationToken);
}

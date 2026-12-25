using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Gamification;

public sealed class AchievementMetricReader(ICompositionReadContext context) : IAchievementMetricReader {
    public Task<int> GetCompletedAcademyArticleCountAsync(
        UserId userId,
        CancellationToken cancellationToken = default) =>
        context.UserLessonProgress
            .AsNoTracking()
            .CountAsync(progress => progress.UserId == userId, cancellationToken);

    public Task<int> GetRecipeCountAsync(UserId userId, CancellationToken cancellationToken) =>
        context.Recipes.AsNoTracking().CountAsync(recipe => recipe.UserId == userId, cancellationToken);

    public async Task<IReadOnlyList<DateTime>> GetWaterDatesAsync(
        UserId userId, TimeZoneInfo timeZone, CancellationToken cancellationToken) =>
        await context.HydrationEntries
            .AsNoTracking()
            .Where(entry => entry.UserId == userId && entry.AmountMl > 0)
            .Select(entry => TimeZoneInfo.ConvertTimeBySystemTimeZoneId(entry.Timestamp, timeZone.Id).Date)
            .Distinct()
            .OrderByDescending(date => date)
            .ToListAsync(cancellationToken);
}

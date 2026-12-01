using System.Diagnostics.CodeAnalysis;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Admin;

public sealed class AdminUserDiaryActivityReader(ICompositionReadContext context) : IAdminUserDiaryActivityReader {
    public async Task<AdminUserDiaryActivity> GetAsync(UserId userId, CancellationToken cancellationToken) =>
        await SummarizeActivity(context.Meals.AsNoTracking().Where(meal => meal.UserId == userId))
            .Select(activity => new AdminUserDiaryActivity(activity.MealCount, activity.ActiveDayCount, activity.LastMealAddedAtUtc))
            .SingleOrDefaultAsync(cancellationToken)
        ?? new AdminUserDiaryActivity(0, 0, LastMealAddedAtUtc: null);

    public async Task<IReadOnlyList<UserId>> GetFeedbackCandidateIdsAsync(
        DateTime registeredSinceUtc,
        DateTime inactiveThroughUtc,
        int minimumActiveDays,
        CancellationToken cancellationToken) {
        IQueryable<User> accounts = context.Users.AsNoTracking().Where(user =>
            user.Id != SystemContentOwner.Id && user.IsActive && user.DeletedAt == null &&
            user.IsEmailConfirmed && !string.IsNullOrWhiteSpace(user.Email) &&
            user.CreatedOnUtc >= registeredSinceUtc && user.CreatedOnUtc <= inactiveThroughUtc &&
            (user.Activity == null || user.Activity.LastActiveAtUtc <= inactiveThroughUtc));
        IQueryable<Meal> meals = from meal in context.Meals.AsNoTracking()
                                 join account in accounts on meal.UserId equals account.Id
                                 select meal;

        return await SummarizeActivity(meals)
            .Where(activity => activity.ActiveDayCount >= minimumActiveDays &&
                activity.LastMealAddedAtUtc <= inactiveThroughUtc)
            .Select(activity => activity.UserId)
            .ToListAsync(cancellationToken);
    }

    private static IQueryable<DiaryActivityByUser> SummarizeActivity(IQueryable<Meal> meals) =>
        meals.AsNoTracking().GroupBy(meal => meal.UserId)
            .Select(group => new DiaryActivityByUser {
                UserId = group.Key,
                MealCount = group.Count(),
                ActiveDayCount = group.Select(meal => meal.CreatedOnUtc.Date).Distinct().Count(),
                LastMealAddedAtUtc = group.Max(meal => meal.CreatedOnUtc),
            });

    // EF translates this intermediate projection into SQL before materializing the query result.
    private sealed class DiaryActivityByUser {
        [ExcludeFromCodeCoverage]
        public required UserId UserId { get; init; }
        [ExcludeFromCodeCoverage]
        public required int MealCount { get; init; }
        [ExcludeFromCodeCoverage]
        public required int ActiveDayCount { get; init; }
        [ExcludeFromCodeCoverage]
        public required DateTime LastMealAddedAtUtc { get; init; }
    }
}

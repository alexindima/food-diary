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

    public async Task<AdminDiaryFeedbackAccount?> FindFeedbackAccountAsync(
        string email, DateTime nowUtc, CancellationToken cancellationToken) {
        string normalized = email.Trim().ToLowerInvariant();
        IQueryable<User> accounts = context.Users.AsNoTracking().Where(user =>
            user.Id != SystemContentOwner.Id && user.DeletedAt == null && user.Email == normalized);
        IQueryable<User> expired = AdminUserPremiumAccessReader.WithExpiredTrialWithoutSubscription(context, accounts, nowUtc);
        IQueryable<Meal> meals = context.Meals.AsNoTracking().Where(meal => accounts.Any(user => user.Id == meal.UserId));
        IQueryable<AdminDiaryFeedbackAccount> query =
            from user in accounts
            join activity in SummarizeActivity(meals) on user.Id equals activity.UserId into summaries
            from summary in summaries.DefaultIfEmpty()
            select new AdminDiaryFeedbackAccount(user.Id, user.Email, user.Preferences.Language,
                user.IsActive && user.IsEmailConfirmed && !string.IsNullOrWhiteSpace(user.Email) &&
                    !context.AdminMcpQaAccounts.AsNoTracking().Any(qa => qa.UserId == user.Id),
                user.PremiumTrialEndsAtUtc, user.Activity == null ? null : user.Activity.LastActiveAtUtc,
                new AdminUserDiaryActivity((int?)summary!.MealCount ?? 0, (int?)summary.ActiveDayCount ?? 0,
                    (DateTime?)summary.LastMealAddedAtUtc),
                context.DiaryFeedbackReceipts.AsNoTracking().Any(receipt => receipt.UserId == user.Id), expired.AsNoTracking().Any(account => account.Id == user.Id));
        return await query.SingleOrDefaultAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<AdminDiaryFeedbackAccount>> GetFeedbackCandidatesAsync(
        AdminDiaryFeedbackCriteria criteria, int limit, CancellationToken cancellationToken) {
        IQueryable<User> accounts = AdminUserPremiumAccessReader.WithExpiredTrialWithoutSubscription(
            context, context.Users.AsNoTracking(), criteria.NowUtc);
        IQueryable<AdminDiaryFeedbackAccount> candidates =
            from user in accounts
            join activity in QualifiedActivity(context, criteria) on user.Id equals activity.UserId
            where !context.AdminMcpQaAccounts.AsNoTracking().Any(qa => qa.UserId == user.Id) &&
                  !context.DiaryFeedbackReceipts.AsNoTracking().Any(receipt => receipt.UserId == user.Id)
            orderby user.PremiumTrialEndsAtUtc descending, user.Id
            select new AdminDiaryFeedbackAccount(user.Id, user.Email, user.Preferences.Language,
                IsContactable: true, user.PremiumTrialEndsAtUtc, user.Activity == null ? null : user.Activity.LastActiveAtUtc,
                new AdminUserDiaryActivity(activity.MealCount, activity.ActiveDayCount, activity.LastMealAddedAtUtc),
                AlreadyRequested: false, ExpiredTrialWithoutSubscription: true);
        return await candidates.Take(limit).ToListAsync(cancellationToken);
    }

    internal static IQueryable<User> WithFeedbackActivity(
        ICompositionReadContext context, IQueryable<User> users, AdminDiaryFeedbackCriteria criteria) =>
        from user in users
        join activity in QualifiedActivity(context, criteria) on user.Id equals activity.UserId
        select user;

    private static IQueryable<DiaryActivityByUser> QualifiedActivity(
        ICompositionReadContext context, AdminDiaryFeedbackCriteria criteria) {
        IQueryable<User> accounts = context.Users.AsNoTracking().Where(user =>
            user.Id != SystemContentOwner.Id && user.IsActive && user.DeletedAt == null &&
            user.IsEmailConfirmed && !string.IsNullOrWhiteSpace(user.Email) &&
            user.CreatedOnUtc >= criteria.RegisteredSinceUtc && user.CreatedOnUtc <= criteria.InactiveThroughUtc &&
            (user.Activity == null || user.Activity.LastActiveAtUtc <= criteria.InactiveThroughUtc));
        IQueryable<Meal> meals = from meal in context.Meals.AsNoTracking()
                                 join account in accounts on meal.UserId equals account.Id
                                 select meal;
        return SummarizeActivity(meals).Where(activity =>
            activity.ActiveDayCount >= criteria.MinimumActiveDays && activity.LastMealAddedAtUtc <= criteria.InactiveThroughUtc);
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

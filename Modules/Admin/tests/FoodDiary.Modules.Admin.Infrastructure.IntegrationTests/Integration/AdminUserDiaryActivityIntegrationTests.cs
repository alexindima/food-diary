using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.ReadModel.Composition.Admin;

namespace FoodDiary.Modules.Admin.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class AdminUserDiaryActivityIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task DiaryActivity_ComputesCreationDaysAndFiltersCandidatesAtInactivityBoundaries() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var nowUtc = new DateTime(2032, 1, 31, 12, 0, 0, DateTimeKind.Utc);
        DateTime registeredSince = nowUtc.AddDays(-30);
        DateTime inactiveThrough = nowUtc.AddDays(-7);
        DateTime beforeMidnight = inactiveThrough.Date.AddHours(-1);
        DateTime afterMidnight = inactiveThrough.Date.AddHours(1);

        User qualifying = AddAccount(registeredSince);
        AddMeals(qualifying, beforeMidnight, afterMidnight, inactiveThrough);
        context.Set<UserActivity>().Add(UserActivity.Create(qualifying.Id, inactiveThrough));

        User unknownActivity = AddAccount(registeredSince.AddDays(1));
        AddMeals(unknownActivity, beforeMidnight, afterMidnight);

        User oneDay = AddAccount(registeredSince);
        AddMeals(oneDay, afterMidnight, inactiveThrough);

        User recentMeal = AddAccount(registeredSince);
        AddMeals(recentMeal, beforeMidnight, inactiveThrough.AddMinutes(1));

        User returned = AddAccount(registeredSince);
        AddMeals(returned, beforeMidnight, afterMidnight);
        context.Set<UserActivity>().Add(UserActivity.Create(returned.Id, inactiveThrough.AddMinutes(1)));

        User oldAccount = AddAccount(registeredSince.AddMinutes(-1));
        AddMeals(oldAccount, beforeMidnight, afterMidnight);

        User unconfirmed = AddAccount(registeredSince, confirmed: false);
        AddMeals(unconfirmed, beforeMidnight, afterMidnight);

        User inactive = AddAccount(registeredSince);
        AddMeals(inactive, beforeMidnight, afterMidnight);

        User deleted = AddAccount(registeredSince);
        AddMeals(deleted, beforeMidnight, afterMidnight);

        User empty = AddAccount(registeredSince);
        await context.SaveChangesAsync();
        inactive.Deactivate(nowUtc);
        deleted.MarkDeleted(nowUtc);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var reader = new AdminUserDiaryActivityReader(context);
        AdminUserDiaryActivity activity = await reader.GetAsync(qualifying.Id, CancellationToken.None);
        AdminUserDiaryActivity emptyActivity = await reader.GetAsync(empty.Id, CancellationToken.None);
        var criteria = new AdminDiaryFeedbackCriteria(nowUtc, registeredSince, inactiveThrough, MinimumActiveDays: 2);
        IReadOnlyList<AdminDiaryFeedbackAccount> candidates = await reader.GetFeedbackCandidatesAsync(criteria, limit: 10, CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(new AdminUserDiaryActivity(3, 2, inactiveThrough), activity),
            () => Assert.Equal(new AdminUserDiaryActivity(0, 0, LastMealAddedAtUtc: null), emptyActivity),
            () => Assert.Equal(2, candidates.Count),
            () => Assert.Contains(candidates, account => account.UserId == qualifying.Id && account.DiaryActivity == activity &&
                account.LastActiveAtUtc == inactiveThrough && account.IsContactable && !account.AlreadyRequested && account.ExpiredTrialWithoutSubscription),
            () => Assert.Contains(candidates, account => account.UserId == unknownActivity.Id && account.LastActiveAtUtc == null),
            () => Assert.Empty(context.ChangeTracker.Entries()));

        User AddAccount(DateTime registeredAtUtc, bool confirmed = true) {
            var user = User.Create($"diary-activity-{Guid.NewGuid():N}@example.com", "hash");
            user.SetEmailConfirmed(confirmed);
            user.StartPremiumTrial(registeredAtUtc, TimeSpan.FromDays(7));
            context.Users.Add(user);
            context.Entry(user).Property(account => account.CreatedOnUtc).CurrentValue = registeredAtUtc;
            return user;
        }

        void AddMeals(User user, params DateTime[] additions) {
            for (int index = 0; index < additions.Length; index++) {
                // The date selected for each meal is independent of its creation day.
                var meal = Meal.Create(user.Id, nowUtc.AddMonths(-2).AddDays(index));
                context.Meals.Add(meal);
                context.Entry(meal).Property(item => item.CreatedOnUtc).CurrentValue = additions[index];
            }
        }
    }
}

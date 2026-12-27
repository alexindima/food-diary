using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.BodyMetrics.Domain.Entities.Tracking;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Runtime.Persistence;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Admin.Infrastructure.IntegrationTests.Integration;

public sealed partial class AdminUserPageIntegrationTests {
    [RequiresDockerFact]
    public async Task Detail_KeepsLocalWeightPremiumAndDiaryOnSameSnapshotAsAccount() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        seed.Users.Add(User.CreateSystemContentOwner());
        User account = AddAccount(seed, "detail", Now, hasDiary: false);
        account.SetTimeZone("Pacific/Kiritimati");
        DateTime localToday = Now.Date.AddDays(1);
        seed.WeightEntries.AddRange(
            WeightEntry.Create(account.Id, Now.Date, 82),
            WeightEntry.Create(account.Id, localToday, 81),
            WeightEntry.Create(account.Id, localToday.AddDays(1), 80));
        await seed.SaveChangesAsync();

        var change = new BeforeSecondUserQuery(async token => {
            account.SetTimeZone("UTC");
            account.SetPremiumAccessEnd(Now);
            account.MarkDeleted(Now);
            seed.Meals.Add(Meal.Create(account.Id, Now));
            await seed.SaveChangesAsync(token);
        });
        await using ServiceProvider provider = CreateProvider(seed, change);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IAdminUserDetailReader reader = scope.ServiceProvider.GetRequiredService<IAdminUserDetailReader>();
        AdminUserDetail? original = await reader.GetAsync(account.Id, Now, CancellationToken.None);
        Assert.True(change.Applied);
        Assert.NotNull(original);
        Assert.Null(original.User.DeletedAt);
        Assert.Null(original.PremiumAccess[account.Id].RoleEndsAtUtc);
        Assert.Equal(81, original.LatestWeightKg);
        Assert.Equal(localToday, original.LatestWeightDate);
        Assert.Equal(0, original.DiaryActivity.ActiveDayCount);

        AdminUserDetail? deleted = await reader.GetAsync(account.Id, Now, CancellationToken.None);
        Assert.NotNull(deleted);
        Assert.Equal(Now, deleted.User.DeletedAt);
        Assert.Equal(Now, deleted.PremiumAccess[account.Id].RoleEndsAtUtc);
        Assert.Equal(82, deleted.LatestWeightKg);
        Assert.Equal(Now.Date, deleted.LatestWeightDate);
        Assert.Equal(1, deleted.DiaryActivity.ActiveDayCount);
        Assert.Null(await reader.GetAsync(SystemContentOwner.Id, Now, CancellationToken.None));
        Assert.Empty(scope.ServiceProvider.GetRequiredService<SharedPersistenceDbContext>().ChangeTracker.Entries());
    }
}

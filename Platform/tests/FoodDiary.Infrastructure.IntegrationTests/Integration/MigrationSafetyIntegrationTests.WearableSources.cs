using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Wearables.Domain.Entities;
using FoodDiary.Modules.WeeklyGoals.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class MigrationSafetyIntegrationTests {
    [RequiresDockerFact]
    public async Task WearableSourcesUpgrade_PreservesLegacyReadingsAndReminderWindowAsync() {
        const string previous = "20261215005558_IndexBillingAgreementHistory";
        const string migration = "20261215101734_IsolateWearableSourcesAndReminderSchedules";
        await using FoodDiaryDbContext context = await CreateBaselineDatabaseAsync();
        IMigrator migrator = context.GetService<IMigrator>();
        await migrator.MigrateAsync(previous);
        var owner = User.Create("source@example.test", "hash");
        await InitialBaselineUserFixture.InsertAccountsAsync(context, owner);
        DateTime monday = new(2026, 12, 14, 0, 0, 0, DateTimeKind.Utc);
        DateTime updated = monday.AddHours(1);
        await context.Database.ExecuteSqlAsync($"""
            INSERT INTO "WeeklyGoals" ("Id", "UserId", "WeekStartUtc", "Type", "TargetDays", "ReminderEnabled",
                "ReminderTimeMinutes", "TimeZoneOffsetMinutes", "CreatedOnUtc", "ModifiedOnUtc")
            VALUES ({Guid.NewGuid()}, {owner.Id.Value}, {monday}, 'DiaryLogging', 5, true, 1439, 0, {monday}, {updated});
            INSERT INTO "WearableConnections" ("Id", "UserId", "Provider", "ExternalUserId", "AccessToken", "IsActive", "CreatedOnUtc")
            VALUES ({Guid.NewGuid()}, {owner.Id.Value}, 'Fitbit', 'sample', 'fdp1:sample', true, {monday});
            INSERT INTO "WearableSyncEntries" ("Id", "UserId", "Provider", "DataType", "Date", "Value", "CreatedOnUtc")
            VALUES ({Guid.NewGuid()}, {owner.Id.Value}, 'Fitbit', 'Steps', '2026-12-14', 500, {monday});
            """);

        await migrator.MigrateAsync(migration);
        WearableSyncEntry entry = await context.WearableSyncEntries.AsNoTracking().SingleAsync();
        WearableConnection source = await context.WearableConnections.AsNoTracking().SingleAsync();
        Assert.Equal(500, entry.Value);
        Assert.Equal(0, source.SourceRevision);
        Assert.Equal(source.SourceRevision, entry.SourceRevision);
        WeeklyGoal goal = await context.Set<WeeklyGoal>().SingleAsync();
        Assert.Equal(updated, goal.ReminderScheduleChangedAtUtc);
        DateTime midnight = monday.AddDays(1);
        goal.Update(7, reminderEnabled: true, reminderTimeMinutes: 1439, timeZoneOffsetMinutes: 0, midnight.AddMinutes(1));
        await context.SaveChangesAsync();
        WeeklyGoal saved = await context.Set<WeeklyGoal>().AsNoTracking().SingleAsync();
        Assert.Equal(DateOnly.FromDateTime(monday), saved.GetDueReminderDate(midnight.AddMinutes(15)));

        await migrator.MigrateAsync(previous);
        await migrator.MigrateAsync(migration);
        Assert.Equal(500, (await context.WearableSyncEntries.AsNoTracking().SingleAsync()).Value);
    }
}

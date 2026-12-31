using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Gamification.Domain.Contracts.Enums;
using FoodDiary.Modules.Gamification.Domain.Entities.Achievements;
using FoodDiary.Modules.Gamification.PersistenceModel.Achievements;
using FoodDiary.Modules.Hydration.Domain.Entities.Tracking;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class MigrationSafetyIntegrationTests {
    private const string BeforeAchievementExpansion = "20261225175517_AddGoalMacroScaling";
    private const string AchievementExpansion = "20261225215710_ExpandAchievementCatalog";

    [RequiresDockerFact]
    public async Task AchievementExpansion_QueuesEligibleOwnersAndPreservesCustomDefinitionsAndAwardsAsync() {
        await using FoodDiaryDbContext context = await CreateBaselineDatabaseAsync();
        IMigrator migrator = context.GetService<IMigrator>();
        await migrator.MigrateAsync(BeforeAchievementExpansion);

        var diarist = User.Create("diarist@example.test", "hash");
        var drinker = User.Create("hydration@example.test", "hash");
        var cook = User.Create("cook@example.test", "hash");
        var inactive = User.Create("inactive@example.test", "hash");
        inactive.Deactivate();
        DateTime now = DateTime.UtcNow;
        var pending = AchievementEvaluationOutboxMessage.Create(diarist.Id, now);
        pending.MarkClaimed(now.AddMinutes(5), "catalog-worker");
        var processed = AchievementEvaluationOutboxMessage.Create(drinker.Id, now);
        processed.MarkProcessed(now);
        var custom = AchievementDefinition.Create("meals_1", "meals", AchievementMetric.TotalMeals, 3,
            "Три записи", "Three entries", "Добавьте три записи.", "Add three entries.", "restaurant", 1);
        var earned = UserAchievement.Create(diarist.Id, custom.Key, now, 3, custom.Version);
        await InitialBaselineUserFixture.InsertAccountsAsync(context, diarist, drinker, cook, inactive, User.Create("empty@example.test", "hash"));
        await InitialBaselineMealFixture.InsertAsync(context, Meal.Create(diarist.Id, now), Meal.Create(inactive.Id, now));
        await InitialBaselineRecipeFixture.InsertAsync(context, Recipe.Create(cook.Id, "Soup", 1));
        context.AddRange(HydrationEntry.Create(drinker.Id, now, 250), pending, processed, custom, earned);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        await migrator.MigrateAsync(AchievementExpansion);

        List<AchievementEvaluationOutboxMessage> requests = await context.AchievementEvaluationOutbox.AsNoTracking().ToListAsync();
        Assert.Equal(3, requests.Count);
        AchievementEvaluationOutboxMessage claimed = Assert.Single(requests, item => item.UserId == diarist.Id);
        AchievementEvaluationOutboxMessage reopened = Assert.Single(requests, item => item.UserId == drinker.Id);
        Assert.Multiple(
            () => Assert.Equal(pending.Revision + 1, claimed.Revision),
            () => Assert.Equal(pending.LockedBy, claimed.LockedBy),
            () => Assert.Equal(processed.Revision + 1, reopened.Revision),
            () => Assert.Null(reopened.ProcessedOnUtc),
            () => Assert.Contains(requests, item => item.UserId == cook.Id));
        List<AchievementDefinition> definitions = await context.AchievementDefinitions.AsNoTracking().ToListAsync();
        Assert.Multiple(
            () => Assert.Contains(definitions, item => item.Id == custom.Id && item.Threshold == 3),
            () => Assert.Contains(definitions, item => string.Equals(item.Key, "meals_250", StringComparison.Ordinal) && item.Metric == AchievementMetric.TotalMeals && item.Threshold == 250),
            () => Assert.Contains(definitions, item => string.Equals(item.Key, "diary_days_7", StringComparison.Ordinal) && item.Metric == AchievementMetric.TotalDiaryDays && item.Threshold == 7),
            () => Assert.Contains(definitions, item => string.Equals(item.Key, "diary_days_30", StringComparison.Ordinal) && item.Metric == AchievementMetric.TotalDiaryDays && item.Threshold == 30),
            () => Assert.Contains(definitions, item => string.Equals(item.Key, "water_days_7", StringComparison.Ordinal) && item.Metric == AchievementMetric.TotalWaterDays && item.Threshold == 7),
            () => Assert.Contains(definitions, item => string.Equals(item.Key, "recipes_1", StringComparison.Ordinal) && item.Metric == AchievementMetric.TotalRecipes && item.Threshold == 1));

        var newAward = UserAchievement.Create(cook.Id, "recipes_1", now, 1, 1);
        context.Add(newAward);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        await migrator.MigrateAsync(BeforeAchievementExpansion);
        Assert.True(await context.AchievementDefinitions.AnyAsync(item => item.Id == custom.Id));
        Assert.False(await context.AchievementDefinitions.AnyAsync(item => item.Key == "recipes_1"));
        Assert.True(await context.UserAchievements.AnyAsync(item => item.Id == earned.Id));
        Assert.True(await context.UserAchievements.AnyAsync(item => item.Id == newAward.Id));
        Assert.Equal(3, await context.AchievementEvaluationOutbox.CountAsync());
    }

    [RequiresDockerFact]
    public async Task AchievementExpansion_DowngradeRefusesToRemoveEditedMetricsAsync() {
        await using FoodDiaryDbContext context = await CreateBaselineDatabaseAsync();
        IMigrator migrator = context.GetService<IMigrator>();
        await migrator.MigrateAsync(AchievementExpansion);
        await context.AchievementDefinitions.Where(item => item.Key == "recipes_1")
            .ExecuteUpdateAsync(update => update.SetProperty(item => item.Version, 2));

        PostgresException failure = await Assert.ThrowsAsync<PostgresException>(() => migrator.MigrateAsync(BeforeAchievementExpansion));
        Assert.Equal("P0001", failure.SqlState);
        Assert.True(await context.AchievementDefinitions.AnyAsync(item => item.Key == "recipes_1" && item.Version == 2));
        Assert.True(await context.AchievementDefinitions.AnyAsync(item => item.Key == "meals_1"));
        Assert.Contains(AchievementExpansion, await context.Database.GetAppliedMigrationsAsync(), StringComparer.Ordinal);
    }
}

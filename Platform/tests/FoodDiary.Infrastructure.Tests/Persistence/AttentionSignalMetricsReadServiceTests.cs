using FoodDiary.ReadModel.Composition.Dietologist;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.BodyMetrics.Domain.Entities.Tracking;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Infrastructure.Tests.Persistence;

[ExcludeFromCodeCoverage]
public sealed class AttentionSignalMetricsReadServiceTests {
    [Fact]
    public async Task GetAsync_LoadsMetricsForAllRequestedClientsInOneBatch() {
        DateTime nowUtc = new(2026, 7, 26, 12, 0, 0, DateTimeKind.Utc);
        await using FoodDiaryDbContext context = CreateContext();
        var first = User.Create("first@example.com", "hash");
        var second = User.Create("second@example.com", "hash");
        var firstMeal = Meal.Create(first.Id, nowUtc.AddDays(-2));
        var secondMeal = Meal.Create(second.Id, nowUtc.AddDays(-1));
        var firstWeight = WeightEntry.Create(first.Id, nowUtc.AddDays(-3), 90);
        var secondWeight = WeightEntry.Create(second.Id, nowUtc.AddDays(-2), 75);
        context.AddRange(first, second, firstMeal, secondMeal, firstWeight, secondWeight);
        await context.SaveChangesAsync();
        var service = new AttentionSignalMetricsReadService(context);

        IReadOnlyList<AttentionSignalMetricsReadModel> result = await service.GetAsync(
            [new(first.Id, Diary: true, Calories: true, Weight: true), new(second.Id, Diary: true, Calories: true, Weight: true)], nowUtc, 7);

        Assert.Multiple(
            () => Assert.Equal(2, result.Count),
            () => Assert.Contains(result, item =>
                item.ClientUserId == first.Id.Value &&
                item.LastMealAtUtc == firstMeal.Date &&
                item.WeightPoints.Single().WeightKg == firstWeight.WeightKg),
            () => Assert.Contains(result, item =>
                item.ClientUserId == second.Id.Value &&
                item.LastMealAtUtc == secondMeal.Date &&
                item.WeightPoints.Single().WeightKg == secondWeight.WeightKg));
    }

    [Fact]
    public async Task GetAsync_UsesCompletedClientDaysAndMeasurementDatesAndSkipsUnsharedMetrics() {
        DateTime now = new(2026, 7, 25, 22, 0, 0, DateTimeKind.Utc);
        await using FoodDiaryDbContext context = CreateContext();
        var client = User.Create("calendar@example.test", "hash");
        client.SetTimeZone("Europe/Moscow");
        var yesterday = Meal.Create(client.Id, now.AddHours(-2));
        yesterday.AddProduct(ProductId.New(), ProductUnitQuantity.FromUnits(100));
        yesterday.ApplyNutrition(new MealNutritionUpdate(400, 10, 10, 20, 0, 0, IsAutoCalculated: true));
        var today = Meal.Create(client.Id, now.AddHours(-1));
        var future = Meal.Create(client.Id, now.AddMinutes(1));
        var weight = WeightEntry.Create(client.Id, now.AddDays(1), 83);
        var nextWeight = WeightEntry.Create(client.Id, now.AddDays(2), 86);
        context.AddRange(client, yesterday, today, future, weight, nextWeight);
        await context.SaveChangesAsync();
        var service = new AttentionSignalMetricsReadService(context);

        AttentionSignalMetricsReadModel all = Assert.Single(await service.GetAsync(
            [new(client.Id, Diary: true, Calories: true, Weight: true)], now, 14));
        AttentionSignalMetricsReadModel diaryOnly = Assert.Single(await service.GetAsync(
            [new(client.Id, Diary: true, Calories: false, Weight: false)], now, 14));
        AttentionSignalDailyCaloriesReadModel day = Assert.Single(all.DailyCalories);
        Assert.Multiple(
            () => Assert.Equal(today.Date, all.LastMealAtUtc),
            () => Assert.Equal(400, day.Calories),
            () => Assert.False(day.IsComplete),
            () => Assert.Equal(weight.Date, Assert.Single(all.WeightPoints).Date),
            () => Assert.Empty(diaryOnly.DailyCalories),
            () => Assert.Empty(diaryOnly.WeightPoints));
    }

    [Fact]
    public async Task GetAsync_WithNoClients_DoesNotQueryAndReturnsEmptyResult() {
        await using FoodDiaryDbContext context = CreateContext();
        var service = new AttentionSignalMetricsReadService(context);

        IReadOnlyList<AttentionSignalMetricsReadModel> result = await service.GetAsync(
            [],
            DateTime.UnixEpoch, 7);

        Assert.Empty(result);
    }

    [Fact]
    public async Task GetAsync_PreservesMissingAndAllTimeLastMealsAsync() {
        DateTime nowUtc = new(2026, 7, 26, 12, 0, 0, DateTimeKind.Utc);
        await using FoodDiaryDbContext context = CreateContext();
        var noMeals = User.Create("new-client@example.test", "hash");
        var oldMeals = User.Create("old-meal-client@example.test", "hash");
        var unrelated = User.Create("other-client@example.test", "hash");
        var oldMeal = Meal.Create(oldMeals.Id, nowUtc.AddDays(-30));
        context.AddRange(noMeals, oldMeals, unrelated, oldMeal, Meal.Create(unrelated.Id, nowUtc.AddDays(-1)));
        await context.SaveChangesAsync();

        var service = new AttentionSignalMetricsReadService(context);
        IReadOnlyList<AttentionSignalMetricsReadModel> result = await service.GetAsync(
            [new(noMeals.Id, Diary: true, Calories: true, Weight: true), new(oldMeals.Id, Diary: true, Calories: true, Weight: true)], nowUtc, 7);

        Assert.Equal(2, result.Count);
        AttentionSignalMetricsReadModel empty = Assert.Single(result, item => item.ClientUserId == noMeals.Id.Value);
        AttentionSignalMetricsReadModel old = Assert.Single(result, item => item.ClientUserId == oldMeals.Id.Value);
        Assert.Null(empty.LastMealAtUtc);
        Assert.Equal(oldMeal.Date, old.LastMealAtUtc);
        Assert.All(result, item => Assert.Empty(item.DailyCalories));
    }

    private static FoodDiaryDbContext CreateContext() {
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString("N"))
            .Options;
        return new FoodDiaryDbContext(options);
    }
}

using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.ReadModel.Composition.Meals;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Meals.Infrastructure.Persistence.Meals;
using FoodDiary.Modules.Products.Infrastructure.Persistence.Products;
using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Meals.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class MealDaySummaryIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task DailyTotals_UseLocalHalfOpenDays_AndIgnorePageFiltersAndOtherUsers() {
        foreach ((string zoneId, DateOnly day) in new (string, DateOnly)[] {
            ("UTC", new(2026, 1, 1)), ("Asia/Tbilisi", new(2026, 9, 22)),
            ("Asia/Kathmandu", new(2026, 1, 1)), ("Pacific/Kiritimati", new(2026, 1, 1)),
            ("Pacific/Pago_Pago", new(2026, 1, 1)), ("America/New_York", new(2026, 3, 8)),
            ("America/New_York", new(2026, 11, 1)), ("Europe/Berlin", new(2026, 3, 29)),
            ("Europe/Berlin", new(2026, 10, 25)), ("Australia/Lord_Howe", new(2026, 4, 5)),
        }) {
            await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
            var user = User.Create($"daily-{Guid.NewGuid():N}@example.com", "hash");
            var other = User.Create($"other-{Guid.NewGuid():N}@example.com", "hash");
            var zone = TimeZoneInfo.FindSystemTimeZoneById(zoneId);
            DateTime start = LocalCalendar.StartOfDayUtc(day, zone);
            DateTime end = LocalCalendar.StartOfDayUtc(day.AddDays(1), zone);
            Meal[] meals = [CreateMeal(user, start.AddSeconds(-1), 1000), CreateMeal(user, start, 100),
                CreateMeal(user, start.AddHours(1), 200), CreateMeal(user, end.AddSeconds(-1), 300),
                CreateMeal(user, end, 400), CreateMeal(other, start, 5000),
                CreateMeal(user, start.AddDays(-20), 6000)];
            context.AddRange(user, other);
            context.AddRange(meals);
            await context.SaveChangesAsync();
            context.ChangeTracker.Clear();
            var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));
            IReadOnlyList<MealDaySummary> totals = await repository.GetDaySummariesAsync(user.Id, [day, day, day.AddDays(1)], zone);
            MealDaySummary total = Assert.Single(totals, value => value.Date == day);
            Assert.Multiple(() => Assert.Equal(600, total.TotalCalories), () => Assert.Equal(3, total.MealCount),
                () => Assert.Equal(30, total.TotalProteins), () => Assert.Equal(12, total.TotalFats),
                () => Assert.Equal(60, total.TotalCarbs), () => Assert.Equal(6, total.TotalFiber),
                () => Assert.Equal(400, Assert.Single(totals, value => value.Date == day.AddDays(1)).TotalCalories),
                () => Assert.Equal(2, totals.Count));
            var filters = new MealQueryFilters(start, end.AddTicks(-1), [MealType.Breakfast], CaloriesFrom: 150);
            (IReadOnlyList<MealProjectionReadModel> firstItems, int firstCount) = await repository.GetPagedMealProjectionsAsync(user.Id, 1, 1, filters);
            (IReadOnlyList<MealProjectionReadModel> secondItems, int secondCount) = await repository.GetPagedMealProjectionsAsync(user.Id, 2, 1, filters);
            Assert.Single(firstItems);
            Assert.Single(secondItems);
            Assert.Equal(2, firstCount);
            Assert.Equal(2, secondCount);
            Assert.NotEqual(firstItems[0].Id, secondItems[0].Id);
            Assert.Equal(totals, await repository.GetDaySummariesAsync(user.Id, [day, day.AddDays(1)], zone));
            Assert.Empty(context.ChangeTracker.Entries());
            Assert.Empty(await repository.GetDaySummariesAsync(user.Id, [], zone));
        }
    }

    [RequiresDockerFact]
    public async Task NutritionByDay_GroupsRepeatedHourAndIgnoresOtherOwnersAndExclusiveEnd() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"meal-days-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"meal-days-other-{Guid.NewGuid():N}@example.com", "hash");
        var day = new DateOnly(2026, 11, 1);
        var start = new DateTime(2026, 11, 1, 4, 0, 0, DateTimeKind.Utc);
        DateTime next = start.AddHours(25);
        DateTime end = next.AddDays(6);
        context.AddRange(owner, other,
            CreateMeal(owner, start.AddTicks(-10), 5000),
            CreateMeal(owner, start, 100.10),
            CreateMeal(owner, start.AddMinutes(90), 200.20),
            CreateMeal(owner, start.AddMinutes(150), 300.30),
            CreateMeal(owner, next.AddTicks(-10), 400.40),
            CreateMeal(owner, next, 500),
            CreateMeal(owner, end.AddTicks(-10), 600),
            CreateMeal(owner, end, 7000),
            CreateMeal(other, start, 8000));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var reader = new MealNutritionByDayReader(context.Meals);
        var week = new LocalDayIntervals(day, [start, .. Enumerable.Range(0, 7).Select(offset => next.AddDays(offset))]);
        IReadOnlyDictionary<DateOnly, MealDayNutrition> totals =
            (await reader.GetByDayAsync(owner.Id, week, CancellationToken.None)).Value;
        var single = new LocalDayIntervals(day, [start, next]);
        IReadOnlyDictionary<DateOnly, MealDayNutrition> today =
            (await reader.GetByDayAsync(owner.Id, single, CancellationToken.None)).Value;

        Assert.Multiple(
            () => Assert.Equal(3, totals.Count),
            () => Assert.Equal(new MealDayNutrition(1001, 40, 16, 80, 8, 4), totals[day]),
            () => Assert.Equal(500, totals[day.AddDays(1)].TotalCalories),
            () => Assert.Equal(600, totals[day.AddDays(6)].TotalCalories),
            () => Assert.Equal(totals[day], Assert.Single(today).Value),
            () => Assert.Empty(context.ChangeTracker.Entries()));
    }

    private static Meal CreateMeal(User user, DateTime date, double calories) {
        var meal = Meal.Create(user.Id, date, MealType.Breakfast);
        meal.ApplyNutrition(new MealNutritionUpdate(calories, 10, 4, 20, 2, 0, IsAutoCalculated: false));
        return meal;
    }
}

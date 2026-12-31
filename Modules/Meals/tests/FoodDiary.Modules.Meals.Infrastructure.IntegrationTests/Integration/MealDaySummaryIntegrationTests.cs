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
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Entities;

namespace FoodDiary.Modules.Meals.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class MealDaySummaryIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    private sealed class FixedClock(DateTimeOffset utcNow) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => utcNow;
    }

    [RequiresDockerFact]
    public async Task DiaryPage_OrdersNearestFutureDaysBeforeHistory_AcrossPageBoundariesInProfileZone() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        foreach ((string zoneId, DateTimeOffset now, DateOnly today) in new (string, DateTimeOffset, DateOnly)[] {
            ("Asia/Kathmandu", new(2026, 12, 31, 18, 15, 0, TimeSpan.Zero), new(2027, 1, 1)),
            ("America/New_York", new(2026, 11, 1, 3, 59, 59, TimeSpan.Zero), new(2026, 10, 31)),
        }) {
            var user = User.Create($"diary-order-{Guid.NewGuid():N}@example.com", "hash");
            var zone = TimeZoneInfo.FindSystemTimeZoneById(zoneId);
            DateTime Start(int day) => LocalCalendar.StartOfDayUtc(today.AddDays(day), zone);
            Meal[] future = [.. Enumerable.Range(1, 12).Select(day => CreateMeal(user, Start(day), 100))];
            Meal lateTomorrow = CreateMeal(user, Start(2).AddSeconds(-1), 200);
            Meal current = CreateMeal(user, Start(0), 300);
            Meal past = CreateMeal(user, Start(-1), 400);
            Meal older = CreateMeal(user, Start(-2), 500);
            context.AddRange(user, current, past, older, lateTomorrow);
            context.AddRange(future);
            await context.SaveChangesAsync();
            context.ChangeTracker.Clear();

            var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products),
                new MealSourceSnapshotQuery(context), timeProvider: new FixedClock(now));
            async Task<MealDiaryPage> ReadAsync(int page, TimeZoneInfo? calendar) =>
                Assert.IsType<MealDiaryPage>(await repository.GetDiaryPageAsync(user.Id, page, 10,
                    new MealQueryFilters(DateFrom: null, DateTo: null), search: null, calendar, CancellationToken.None));

            MealDiaryPage first = await ReadAsync(1, zone);
            MealDiaryPage second = await ReadAsync(2, zone);
            Assert.Equal(15, first.TotalItems);
            Assert.Equal(first.TotalItems, second.TotalItems);
            Assert.Equal([lateTomorrow.Id.Value, .. future.Take(10).Select(meal => meal.Id.Value)],
                first.Items.Select(meal => meal.Id));
            Assert.Equal([future[10].Id.Value, future[11].Id.Value, current.Id.Value, past.Id.Value, older.Id.Value],
                second.Items.Select(meal => meal.Id));
            Assert.Empty((await ReadAsync(3, zone)).Items);

            MealDiaryPage ungrouped = await ReadAsync(1, calendar: null);
            Assert.Equal(16, ungrouped.TotalItems);
            Assert.Equal(future[^1].Id.Value, ungrouped.Items[0].Id);
            Assert.Empty(context.ChangeTracker.Entries());
        }
    }

    [RequiresDockerFact]
    public async Task DiaryPage_PagesWholeMatchingLocalDates_IncludingFallBackAndFixedOffset() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"diary-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"diary-other-{Guid.NewGuid():N}@example.com", "hash");
        DateTime start = new(2026, 11, 1, 4, 0, 0, DateTimeKind.Utc);
        DateTime end = start.AddHours(25);
        var zone = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");
        var first = Meal.Create(user.Id, start, comment: "Lunch");
        var second = Meal.Create(user.Id, start.AddMinutes(90), comment: "lunch");
        var third = Meal.Create(user.Id, start.AddMinutes(150), comment: "Lunch");
        var fourth = Meal.Create(user.Id, end.AddTicks(-10), comment: "Lunch");
        var tomorrow = Meal.Create(user.Id, end, comment: "Lunch");
        var yesterday = Meal.Create(user.Id, start.AddTicks(-10), comment: "Lunch");
        context.AddRange(user, other, yesterday, first, second, third, fourth, tomorrow,
            Meal.Create(user.Id, start.AddHours(8), comment: "Tea"),
            Meal.Create(user.Id, start.AddDays(-20), comment: "Tea"),
            Meal.Create(other.Id, start.AddDays(-3), comment: "Lunch"));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products),
            new MealSourceSnapshotQuery(context), timeProvider: new FixedClock(new DateTimeOffset(end.AddDays(3))));
        async Task<MealDiaryPage> PageAsync(int page, TimeZoneInfo? calendar) =>
            Assert.IsType<MealDiaryPage>(await repository.GetDiaryPageAsync(user.Id, page, 1, new MealQueryFilters(DateFrom: null, DateTo: null), " LUNCH ", calendar, CancellationToken.None));
        MealDiaryPage day = await PageAsync(2, zone);
        Assert.Equal(3, day.TotalItems);
        Assert.Equal([fourth.Id.Value, third.Id.Value, second.Id.Value, first.Id.Value], day.Items.Select(meal => meal.Id));
        Assert.Equal(tomorrow.Id.Value, Assert.Single((await PageAsync(1, zone)).Items).Id);
        Assert.Equal(yesterday.Id.Value, Assert.Single((await PageAsync(3, zone)).Items).Id);
        Assert.Empty((await PageAsync(4, zone)).Items);
        Assert.Equal(6, (await PageAsync(1, calendar: null)).TotalItems);
        Assert.True(LocalCalendar.TryResolve(timeZoneId: null, -240, out TimeZoneInfo offset));
        Assert.Equal([tomorrow.Id.Value, fourth.Id.Value], (await PageAsync(1, offset)).Items.Select(meal => meal.Id));
        Assert.Empty(context.ChangeTracker.Entries());

        context.AddRange(Enumerable.Range(0, PaginationPolicy.MaxCollectionSize + 1)
            .Select(index => Meal.Create(user.Id, end.AddDays(2).AddSeconds(index))));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        Assert.Null(await repository.GetDiaryPageAsync(user.Id, 1, 1, new MealQueryFilters(DateFrom: null, DateTo: null),
            search: null, zone, CancellationToken.None));
    }

    [RequiresDockerFact]
    public async Task DiarySearch_UsesVisibleHistoricalNamesAndLiteralSearch_AndIncludesAiPhotos() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"diary-names-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"diary-private-{Guid.NewGuid():N}@example.com", "hash");
        DateTime start = new(2026, 11, 1, 4, 0, 0, DateTimeKind.Utc);
        var product = Product.Create(user.Id, "Updated product", MeasurementUnit.G, 100, 100, 52, 0.3, 0.2, 14, 2.4, 0);
        var recipe = Recipe.Create(user.Id, "Updated recipe", 2);
        var secret = Recipe.Create(other.Id, "Secret recipe", 2);
        secret.ChangeVisibility(Visibility.Private);
        var image = ImageAsset.Create(user.Id, "images/meal.jpg", "https://cdn.example.com/meal.jpg");
        var saved = Meal.Create(user.Id, start);
        saved.AddProduct(product.Id, ProductUnitQuantity.FromUnits(100)).ApplyProductSnapshot(
            "Яблоко 50%_A", imageUrl: null, MeasurementUnit.G, 100, 52, 0.3, 0.2, 14, 2.4, 0);
        saved.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1)).ApplyRecipeSnapshot(
            "Saved soup", imageUrl: null, 2, 600, 20, 30, 50, 2, 0);
        var legacy = Meal.Create(user.Id, start.AddMinutes(1));
        legacy.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1));
        legacy.AddRecipe(secret.Id, RecipeServingQuantity.FromServings(1));
        legacy.AddProduct(product.Id, ProductUnitQuantity.FromUnits(100));
        var photo = Meal.Create(user.Id, start.AddMinutes(2));
        photo.AddAiSession(image.Id, AiRecognitionSource.Photo, start, "Dinner note",
            [MealAiItemData.Create("Pear", "Груша", 100, "g", 52, 0.3, 0.2, 14, 2.4, 0),
             MealAiItemData.Create("Banana", "Банан", 120, "g", 105, 1, 0, 27, 3, 0, resolution: MealAiItemResolution.Rejected)]);
        context.AddRange(user, other, product, recipe, secret, image, saved, legacy, photo);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));
        async Task<Guid[]> SearchAsync(string? text, bool? photoOnly = null) {
            MealDiaryPage? page = await repository.GetDiaryPageAsync(user.Id, 1, 1, new MealQueryFilters(DateFrom: null, DateTo: null, HasImage: photoOnly),
                text, TimeZoneInfo.Utc, CancellationToken.None);
            Assert.NotNull(page);
            return [.. page.Items.Select(meal => meal.Id)];
        }
        Assert.Equal([saved.Id.Value], await SearchAsync("Яблоко"));
        Assert.Equal([saved.Id.Value], await SearchAsync("%_"));
        Assert.Equal([saved.Id.Value], await SearchAsync("saved SOUP"));
        Assert.Equal([legacy.Id.Value], await SearchAsync("updated product"));
        Assert.Equal([legacy.Id.Value], await SearchAsync("updated recipe"));
        Assert.Empty(await SearchAsync("secret"));
        Assert.Equal([photo.Id.Value], await SearchAsync("pear"));
        Assert.Equal([photo.Id.Value], await SearchAsync("Груша"));
        Assert.Empty(await SearchAsync("Banana"));
        Assert.Empty(await SearchAsync("Банан"));
        Assert.Equal([photo.Id.Value], await SearchAsync("note"));
        Assert.Equal([photo.Id.Value], await SearchAsync(text: null, photoOnly: true));
        Assert.Equal([legacy.Id.Value, saved.Id.Value], await SearchAsync(text: null, photoOnly: false));
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task DailyCompleteness_UnionsAutomaticSnapshotsPerNutrientWithoutMultiplyingTotals() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"diary-totals-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"diary-totals-other-{Guid.NewGuid():N}@example.com", "hash");
        DateTime instant = new(2026, 2, 14, 21, 0, 0, DateTimeKind.Utc);
        var product = Product.Create(user.Id, "Kiwi", MeasurementUnit.G, 100, 100, 52, 0.3, 0.2, 14, 2.4, 0);
        var recipe = Recipe.Create(user.Id, "Kiwi salad", 2);
        Meal WithSnapshot(User owner, DateTime time, ProductNutrient unknown, bool automatic) {
            var meal = Meal.Create(owner.Id, time);
            meal.AddProduct(product.Id, ProductUnitQuantity.FromUnits(100))
                .ApplyProductSnapshot("Kiwi", imageUrl: null, MeasurementUnit.G, 100, 52, 0.3, 0.2, 14, 2.4, 0, unknown);
            meal.ApplyNutrition(new MealNutritionUpdate(100, 10, 4, 20, 2, 0, automatic));
            return meal;
        }
        Meal first = WithSnapshot(user, instant, ProductNutrient.Fiber, automatic: true);
        first.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1))
            .ApplyRecipeSnapshot("Kiwi salad", imageUrl: null, 2, 100, totalProteins: null, 10, 15, 4, 0);
        context.AddRange(user, other, product, recipe, first,
            WithSnapshot(user, instant.AddHours(1), ProductNutrient.Carbs, automatic: true),
            WithSnapshot(user, instant.AddHours(2), ProductNutrient.Fats, automatic: false),
            WithSnapshot(other, instant, ProductNutrient.Calories, automatic: true),
            WithSnapshot(user, instant.AddDays(1), ProductNutrient.Calories, automatic: false));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var repository = new MealRepository(context.Meals, new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));
        DateOnly day = new(2026, 2, 15);
        Assert.True(LocalCalendar.TryResolve(timeZoneId: null, 345, out TimeZoneInfo offset));
        foreach (TimeZoneInfo zone in new[] { TimeZoneInfo.FindSystemTimeZoneById("Asia/Kathmandu"), offset }) {
            IReadOnlyList<MealDaySummary> summaries = await repository.GetDaySummariesAsync(user.Id, [day, day.AddDays(1)], zone);
            MealDaySummary summary = Assert.Single(summaries, row => row.Date == day);
            Assert.Equal(3, summary.MealCount);
            Assert.Equal(300, summary.TotalCalories);
            Assert.Equal(["proteinsPerBase", "carbsPerBase", "fiberPerBase"], summary.UnknownNutrients);
            Assert.Null(Assert.Single(summaries, row => row.Date != day).UnknownNutrients);
        }
    }

    [RequiresDockerFact]
    public async Task DailyTotals_UseLocalHalfOpenDays_AndIgnorePageFiltersAndOtherUsers() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        foreach ((string zoneId, DateOnly day) in new (string, DateOnly)[] {
            ("UTC", new(2026, 1, 1)), ("Asia/Tbilisi", new(2026, 9, 22)),
            ("Asia/Kathmandu", new(2026, 1, 1)), ("Pacific/Kiritimati", new(2026, 1, 1)),
            ("Pacific/Pago_Pago", new(2026, 1, 1)), ("America/New_York", new(2026, 3, 8)),
            ("America/New_York", new(2026, 11, 1)), ("Europe/Berlin", new(2026, 3, 29)),
            ("Europe/Berlin", new(2026, 10, 25)), ("Australia/Lord_Howe", new(2026, 4, 5)),
        }) {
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

using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Usda.Contracts.Common;
using FoodDiary.Modules.Usda.Contracts.Models;
using FoodDiary.Modules.Usda.Domain.Entities;
using FoodDiary.Modules.Usda.Infrastructure;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Abstractions;
using FoodDiary.ReadModel.Composition;
using FoodDiary.ReadModel.Composition.Meals;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class MealProductNutritionQueryIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task WeeklyReader_OnlyCountsCompleteOwnerDaysWithVerifiedPortionsAndLocalReferences() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("usda-week-owner@example.com", "hash");
        var other = User.Create("usda-week-other@example.com", "hash");
        var spinach = Product.Create(owner.Id, "Spinach", MeasurementUnit.G, 100, 50, 23, 2.9, 0.4, 3.6, 2.2, 0);
        spinach.LinkToUsdaFood(10);
        var recipe = Recipe.Create(owner.Id, "Soup", 2);
        var day = new DateTime(2026, 5, 2, 0, 0, 0, DateTimeKind.Utc);
        Meal WithSpinach(DateTime date) {
            var meal = Meal.Create(owner.Id, date);
            MealItem item = meal.AddProduct(spinach.Id, ProductUnitQuantity.FromUnits(50));
            item.ApplyProductSnapshot("Spinach", imageUrl: null, MeasurementUnit.G, 100, 23, 2.9, 0.4, 3.6, 2.2, 0);
            return meal;
        }

        Meal mixed = WithSpinach(day.AddDays(1));
        mixed.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1));
        var uncovered = Meal.Create(owner.Id, day.AddDays(2).AddHours(1));
        var foreign = Meal.Create(other.Id, day.AddHours(1));
        var missingSnapshot = Meal.Create(owner.Id, day.AddDays(3));
        missingSnapshot.AddProduct(spinach.Id, ProductUnitQuantity.FromUnits(50));
        context.AddRange(owner, other, spinach, recipe, WithSpinach(day), mixed, WithSpinach(day.AddDays(2)),
            uncovered, foreign, missingSnapshot, WithSpinach(day.AddDays(4)),
            new UsdaFood { FdcId = 10, Description = "Spinach" },
            new UsdaNutrient { Id = 1162, Name = "Vitamin C", UnitName = "MG" },
            new UsdaFoodNutrient { Id = 1, FdcId = 10, NutrientId = 1162, Amount = 20 },
            new DailyReferenceValue { Id = 1, NutrientId = 1162, Value = 90, Unit = "mg", AgeGroup = "adult", Gender = "all" });
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        await using ServiceProvider services = new ServiceCollection()
            .AddSingleton(context).AddSingleton<IModuleContextFactory>(context)
            .AddReadModelComposition().AddWeeklyMicronutrientRead().BuildServiceProvider();
        await using AsyncServiceScope scope = services.CreateAsyncScope();
        IWeeklyMicronutrientReader reader = scope.ServiceProvider.GetRequiredService<IWeeklyMicronutrientReader>();
        WeeklyMicronutrientDay result = Assert.Single(
            await reader.ReadAsync(owner.Id, day, day.AddDays(4), TimeZoneInfo.Utc, CancellationToken.None));

        Assert.Equal(new WeeklyMicronutrientDay(DateOnly.FromDateTime(day), "vitamin_c_mg", 10, 90), result);
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task GetForDateAsync_ProjectsOnlyTheOwnersProductsWithinTheUtcDayAndLimit() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("meal-nutrition-owner@example.com", "hash");
        var other = User.Create("meal-nutrition-other@example.com", "hash");
        var spinach = Product.Create(owner.Id, "Spinach", MeasurementUnit.G, 100, 50, 23, 2.9, 0.4, 3.6, 2.2, 0);
        spinach.LinkToUsdaFood(10);
        var drink = Product.Create(owner.Id, "Drink", MeasurementUnit.Ml, 100, 100, 130, 2.7, 0.3, 28, 0.4, 0);
        var recipe = Recipe.Create(owner.Id, "Soup", 2);
        var day = new DateTime(2026, 5, 2, 0, 0, 0, DateTimeKind.Utc);
        var start = Meal.Create(owner.Id, day);
        MealItem linked = start.AddProduct(spinach.Id, ProductUnitQuantity.FromUnits(50));
        start.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1));
        var end = Meal.Create(owner.Id, day.AddDays(1).AddMicroseconds(-1));
        MealItem unlinked = end.AddProduct(drink.Id, ProductUnitQuantity.FromUnits(125));
        var before = Meal.Create(owner.Id, day.AddMicroseconds(-1));
        before.AddProduct(spinach.Id, ProductUnitQuantity.FromUnits(70));
        var after = Meal.Create(owner.Id, day.AddDays(1));
        after.AddProduct(spinach.Id, ProductUnitQuantity.FromUnits(75));
        var foreign = Meal.Create(other.Id, day.AddHours(12));
        foreign.AddProduct(spinach.Id, ProductUnitQuantity.FromUnits(80));
        context.AddRange(owner, other, spinach, drink, recipe, start, end, before, after, foreign);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        // Composition provides the USDA reader even when no Meals repository is registered.
        await using ServiceProvider services = new ServiceCollection().AddSingleton(context).AddReadModelComposition().BuildServiceProvider();
        await using AsyncServiceScope scope = services.CreateAsyncScope();
        IUsdaMealNutritionReadService reader = Assert.IsType<MealProductNutritionQuery>(
            scope.ServiceProvider.GetRequiredService<IUsdaMealNutritionReadService>());
        DateTime instant = day.AddHours(23).AddMinutes(30);
        IReadOnlyList<UsdaMealProductNutritionReadModel> rows = await reader.GetForDateAsync(owner.Id, instant, 10, CancellationToken.None);
        IReadOnlyList<UsdaMealProductNutritionReadModel> limited = await reader.GetForDateAsync(owner.Id, instant, 1, CancellationToken.None);

        var grams = new UsdaMealProductNutritionReadModel(50, MeasurementUnit.G, 10);
        var volume = new UsdaMealProductNutritionReadModel(125, MeasurementUnit.Ml, UsdaFdcId: null);
        UsdaMealProductNutritionReadModel[] expected = linked.Id.Value.CompareTo(unlinked.Id.Value) < 0
            ? [grams, volume]
            : [volume, grams];
        Assert.Equal(expected, rows);
        Assert.Equal(expected[0], Assert.Single(limited));
        Assert.Empty(context.ChangeTracker.Entries());
    }
}

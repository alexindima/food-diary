using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.ReadModel.Composition.Meals;
using FoodDiary.Domain.Primitives;

namespace FoodDiary.Modules.Meals.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class MealItemDisplayReadServiceIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task BatchDisplay_ScoresSavedNutritionWithOnlyTheVisibleProductTypeAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("diary@example.test", "hash");
        var owner = User.Create("catalogue@example.test", "hash");
        var product = Product.Create(owner.Id, "Updated", MeasurementUnit.G, 100, 100, 180, 3, 1, 20, 3, 0, productType: ProductType.Vegetable);
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        MealItem item = meal.AddProduct(product.Id, ProductUnitQuantity.FromUnits(100));
        item.ApplyProductSnapshot("Stored", imageUrl: null, MeasurementUnit.G, 100, 100, 3, 1, 20, 3, 0);
        context.AddRange(user, owner, product, meal);
        await context.SaveChangesAsync();
        var service = new MealItemDisplayReadService(context);

        MealItemDisplayReadModel visible = Assert.Single(await service.GetByMealIdsAsync(user.Id, [meal.Id], CancellationToken.None));
        product.ChangeVisibility(Visibility.Private);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        MealItemDisplayReadModel hidden = Assert.Single(await service.GetByMealIdsAsync(user.Id, [meal.Id], CancellationToken.None));

        Assert.Multiple(
            () => Assert.Equal(100, visible.ProductCaloriesPerBase),
            () => Assert.Equal(72, visible.ProductQualityScore),
            () => Assert.Equal("green", visible.ProductQualityGrade),
            () => Assert.Equal(100, hidden.ProductCaloriesPerBase),
            () => Assert.Equal(57, hidden.ProductQualityScore),
            () => Assert.Equal("yellow", hidden.ProductQualityGrade));
    }

    [RequiresDockerFact]
    public async Task BatchDisplay_PreservesSnapshotsLegacyFallbackAndTenantIsolationWithoutTracking() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("display-owner@example.com", "hash");
        var other = User.Create("display-other@example.com", "hash");
        var product = Product.Create(user.Id, "Current apple", MeasurementUnit.G, 100, 100, 52, 0.3, 0.2, 14, 2.4, 0, productType: ProductType.Fruit);
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        var foreignMeal = Meal.Create(other.Id, DateTime.UtcNow);
        MealItem snapshot = meal.AddProduct(product.Id, ProductUnitQuantity.FromUnits(100));
        snapshot.ApplyProductSnapshot("Original apple", imageUrl: null, MeasurementUnit.G, 100, 40, 0.2, 0.1, 10, 2, 0);
        MealItem legacy = meal.AddProduct(product.Id, ProductUnitQuantity.FromUnits(150));
        foreignMeal.AddProduct(product.Id, ProductUnitQuantity.FromUnits(200));
        context.AddRange(user, other, product, meal, foreignMeal);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var service = new MealItemDisplayReadService(context);
        IReadOnlyList<MealItemDisplayReadModel> items = await service.GetByMealIdsAsync(user.Id, [meal.Id, foreignMeal.Id], CancellationToken.None);

        Assert.Equal(2, items.Count);
        MealItemDisplayReadModel frozen = Assert.Single(items, item => item.Id == snapshot.Id.Value);
        MealItemDisplayReadModel current = Assert.Single(items, item => item.Id == legacy.Id.Value);
        Assert.Equal("Original apple", frozen.ProductName);
        Assert.Equal(40, frozen.ProductCaloriesPerBase);
        Assert.Equal("Current apple", current.ProductName);
        Assert.Equal(52, current.ProductCaloriesPerBase);
        Assert.NotNull(frozen.ProductQualityScore);
        Assert.All(items, item => Assert.Equal(meal.Id.Value, item.MealId));
        Assert.Empty(await service.GetByMealIdsAsync(user.Id, [], CancellationToken.None));
        Assert.Empty(context.ChangeTracker.Entries());
    }
}

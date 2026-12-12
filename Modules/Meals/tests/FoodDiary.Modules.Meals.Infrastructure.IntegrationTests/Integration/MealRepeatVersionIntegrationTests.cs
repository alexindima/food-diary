using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Meals.Infrastructure.Persistence.Meals;
using FoodDiary.Modules.Products.Infrastructure.Persistence.Products;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.ReadModel.Composition.Meals;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Meals.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class MealRepeatVersionIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task Update_OnlyEstimatedPortionChanges_AdvancesRepeatSourceVersionAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"portion-{Guid.NewGuid():N}@example.com", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        meal.AddAiSession(imageAssetId: null, AiRecognitionSource.Photo, meal.Date, notes: null,
            [new MealAiItemData("Toast", nameLocal: null, 100, "g", 120, 5, 3, 20, 2, 0)]);
        meal.ApplyNutrition(new MealNutritionUpdate(120, 5, 3, 20, 2, 0, IsAutoCalculated: false, ManualCalories: 120));
        context.AddRange(user, meal);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var repository = new MealRepository(context.Meals, new MealProductNutritionQuery(context),
            new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));
        Meal? tracked = await repository.GetByIdAsync(meal.Id, user.Id, includeItems: true, asTracking: true);
        Assert.NotNull(tracked);
        uint before = context.Entry(tracked).Property<uint>("xmin").CurrentValue;
        MealAiItem portion = Assert.Single(Assert.Single(tracked.AiSessions).Items);
        Assert.True(portion.TryScalePortion(150));
        await repository.UpdateAsync(tracked);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        uint after = await context.Meals.Where(m => m.Id == meal.Id).Select(m => EF.Property<uint>(m, "xmin")).SingleAsync();
        Assert.NotEqual(before, after);
        Meal? source = await repository.GetRepeatSourceAsync(meal.Id, user.Id);
        Assert.NotNull(source);
        Assert.Equal(150, Assert.Single(Assert.Single(source.AiSessions).Items).Amount);
        Assert.Equal(120, source.ManualCalories);
    }
}

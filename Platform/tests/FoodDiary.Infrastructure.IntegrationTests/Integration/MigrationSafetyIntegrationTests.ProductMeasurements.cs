using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class MigrationSafetyIntegrationTests {
    [RequiresDockerFact]
    public async Task ProductMeasurementsUpgrade_ResolvesNestedFlagsOnceWithoutReinterpretingHistoricalUnitsAsync() {
        const string previous = "20261215101734_IsolateWearableSourcesAndReminderSchedules";
        const string migration = "20261215174818_PreserveNutritionCompletenessAndProductBasis";
        await using FoodDiaryDbContext context = await CreateBaselineDatabaseAsync();
        IMigrator migrator = context.GetService<IMigrator>();
        await migrator.MigrateAsync(migration);
        var owner = User.Create("measurement@example.test", "hash");
        var product = Product.Create(owner.Id, "Soup", MeasurementUnit.Ml, 100, 100, 50, 0, 0, 0, 0, 0,
            unknownNutrients: ProductNutrient.Fiber);
        product.UpdateCoreIdentity(name: "Soup with herbs");
        var child = Recipe.Create(owner.Id, "Child", 1);
        child.AddStep(1, "Mix").AddProductIngredient(product.Id, ProductUnitQuantity.FromUnits(100));
        var parent = Recipe.Create(owner.Id, "Parent", 1);
        RecipeStep step = parent.AddStep(1, "Mix");
        step.AddNestedRecipeIngredient(child.Id, RecipeServingQuantity.FromServings(1));
        step.AddTextIngredient("Pepper");
        parent.SetMissingIngredientCount(1);
        var manual = Recipe.Create(owner.Id, "Manually measured", 1);
        manual.AddStep(1, "Mix").AddNestedRecipeIngredient(parent.Id, RecipeServingQuantity.FromServings(1));
        manual.SetManualNutrition(100, 1, 1, 1, 0, 0);
        var meal = Meal.Create(owner.Id, DateTime.UtcNow);
        MealItem matching = meal.AddProduct(product.Id, ProductUnitQuantity.FromUnits(100));
        matching.ApplyProductSnapshot("Soup", imageUrl: null, MeasurementUnit.Ml, 100, 50, 0, 0, 0, 0, 0);
        MealItem historical = meal.AddProduct(product.Id, ProductUnitQuantity.FromUnits(100));
        historical.ApplyProductSnapshot("Soup", imageUrl: null, MeasurementUnit.G, 100, 50, 0, 0, 0, 0, 0);
        await InitialBaselineUserFixture.InsertAccountsAsync(context, owner);
        await InitialBaselineMealFixture.InsertAsync(context, meal);
        await InitialBaselineRecipeFixture.InsertAsync(context, child, parent, manual);
        context.Add(product);
        context.AddRange(child.Steps.Concat(parent.Steps).Concat(manual.Steps));
        await context.SaveChangesAsync();
        await InitialBaselineMealFixture.InsertProductItemsAsync(context, matching, historical);
        context.ChangeTracker.Clear();

        await migrator.MigrateAsync(previous);
        await migrator.MigrateAsync(migration);
        var recipes = context.Recipes.Select(recipe => new { recipe.Id, recipe.UnknownNutrients, recipe.MissingIngredientCount });
        var nested = await recipes.SingleAsync(recipe => recipe.Id == child.Id);
        Assert.Equal(ProductNutrient.Fiber, nested.UnknownNutrients);
        Assert.Equal(1, nested.MissingIngredientCount);
        var root = await recipes.SingleAsync(recipe => recipe.Id == parent.Id);
        Assert.Equal(ProductNutrientFields.All, root.UnknownNutrients);
        Assert.Equal(2, root.MissingIngredientCount);
        Assert.Equal(ProductNutrient.None, (await recipes.SingleAsync(recipe => recipe.Id == manual.Id)).UnknownNutrients);
        var snapshots = context.MealItems.Select(item => new {
            item.Id,
            item.SnapshotUnknownNutrients,
            item.SnapshotProductRevision,
            item.SnapshotUnit,
        });
        var matched = await snapshots.SingleAsync(item => item.Id == matching.Id);
        Assert.Equal(ProductNutrient.Fiber, matched.SnapshotUnknownNutrients);
        Assert.Equal(1, matched.SnapshotProductRevision);
        var original = await snapshots.SingleAsync(item => item.Id == historical.Id);
        Assert.Equal(ProductNutrient.None, original.SnapshotUnknownNutrients);
        Assert.Equal(0, original.SnapshotProductRevision);
        Assert.Equal("G", original.SnapshotUnit);
    }
}

using System.Data.Common;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.ReadModel.Composition;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class RecipeNutritionReadIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task AccessibleBatch_MatchesOverviewForEachViewerInOneQueryWithoutGalleryOrUsageAsync() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("nutrition-owner@example.test", "hash");
        var reader = User.Create("nutrition-reader@example.test", "hash");
        var visible = Product.Create(owner.Id, "Grain", MeasurementUnit.G, 100, 100, 120, 3, 2, 21, 0, 0,
            unknownNutrients: ProductNutrient.Fiber);
        var hidden = Product.Create(owner.Id, "Spice", MeasurementUnit.G, 100, 100, 200, 12, 6, 20, 4, 2,
            visibility: Visibility.Private);
        var automatic = Recipe.Create(owner.Id, "Bowl", 2, imageUrl: "https://example.test/bowl.jpg");
        automatic.AddStep(1, "Cook").AddProductIngredient(visible.Id, ProductUnitQuantity.FromUnits(25));
        automatic.AddStep(2, "Season").AddProductIngredient(hidden.Id, ProductUnitQuantity.FromUnits(50));
        automatic.ApplyComputedNutrition(999, 98, 97, 96, 95, 94);
        var manual = Recipe.Create(owner.Id, "Sauce", 4);
        manual.AddStep(1, "Mix").AddProductIngredient(visible.Id, ProductUnitQuantity.FromUnits(10));
        manual.SetManualNutrition(340, 13, 12, 41, 5, 3);
        var parent = Recipe.Create(owner.Id, "Portion", 1);
        parent.AddStep(1, "Pour").AddNestedRecipeIngredient(manual.Id, RecipeServingQuantity.FromServings(1.5));
        var draft = Recipe.Create(owner.Id, "Draft", 3, visibility: Visibility.Private);
        draft.AddStep(1, "Stir").AddTextIngredient("Seasoning");
        draft.ApplyComputedNutrition(321, 12, 11, 10, 9, 8);
        seed.AddRange(owner, reader, visible, hidden, automatic, manual, parent, draft, Recipe.Create(owner.Id, "Unrequested", 1));
        await seed.SaveChangesAsync();

        var capture = new QueryCapture();
        var services = new ServiceCollection();
        services.AddDbContext<FoodDiaryDbContext>(options => options.UseNpgsql(seed.Database.GetConnectionString()!).AddInterceptors(capture));
        services.AddReadModelComposition();
        await using ServiceProvider provider = services.BuildServiceProvider();
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        FoodDiaryDbContext context = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        IRecipeOverviewReadService overview = scope.ServiceProvider.GetRequiredService<IRecipeOverviewReadService>();
        IRecipeNutritionReadService nutrition = scope.ServiceProvider.GetRequiredService<IRecipeNutritionReadService>();
        RecipeId[] ids = [automatic.Id, manual.Id, parent.Id, draft.Id, automatic.Id, RecipeId.New()];

        Assert.Empty(await nutrition.GetAccessibleByIdsAsync([], owner.Id));
        Assert.Empty(capture.Commands);
        IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot> owned = await CompareAsync(owner.Id, CancellationToken.None);
        IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot> shared = await CompareAsync(reader.Id, CancellationToken.None);

        // The hidden product contributes to both totals, but only the owner can see its unit for the serving mass.
        Assert.Multiple(
            () => Assert.Equal(4, owned.Count),
            () => Assert.Equal(3, shared.Count),
            () => Assert.DoesNotContain(draft.Id, shared.Keys),
            () => Assert.Null(owned[draft.Id].TotalCalories),
            () => Assert.Equal(ProductNutrientFields.All, owned[draft.Id].UnknownNutrients),
            () => Assert.Equal(130, owned[automatic.Id].TotalCalories),
            () => Assert.Equal(130, shared[automatic.Id].TotalCalories),
            () => Assert.Equal(ProductNutrient.Fiber, shared[automatic.Id].UnknownNutrients),
            () => Assert.NotEqual(owned[automatic.Id].ServingRevision, shared[automatic.Id].ServingRevision, StringComparer.Ordinal),
            () => Assert.Equal(340, shared[manual.Id].TotalCalories),
            () => Assert.Equal(ProductNutrient.None, shared[manual.Id].UnknownNutrients),
            () => Assert.Equal(127.5, shared[parent.Id].TotalCalories),
            () => Assert.Empty(context.ChangeTracker.Entries()));

        async Task<IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot>> CompareAsync(UserId viewer, CancellationToken cancellationToken) {
            IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem> expected = await overview.GetByIdsWithUsageAsync(
                ids, viewer, cancellationToken: cancellationToken);
            capture.Commands.Clear();
            IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot> actual = await nutrition.GetAccessibleByIdsAsync(ids, viewer, cancellationToken);
            string sql = Assert.Single(capture.Commands);
            Assert.Multiple(
                () => Assert.DoesNotContain("\"RecipeImages\"", sql, StringComparison.Ordinal),
                () => Assert.DoesNotContain("\"RecipeStepImages\"", sql, StringComparison.Ordinal),
                () => Assert.DoesNotContain("\"MealItems\"", sql, StringComparison.Ordinal),
                () => Assert.DoesNotContain("\"MealPlanMeals\"", sql, StringComparison.Ordinal),
                () => Assert.DoesNotContain("count(", sql, StringComparison.OrdinalIgnoreCase),
                () => Assert.Equal(expected.Count, actual.Count));
            foreach (RecipeOverviewReadItem item in expected.Values) {
                Assert.Equal(new RecipeNutritionSnapshot(item.Id, item.Name, item.ImageUrl, item.Servings,
                    item.TotalCalories, item.TotalProteins, item.TotalFats, item.TotalCarbs, item.TotalFiber,
                    item.TotalAlcohol, item.UnknownNutrients, item.ServingRevision) {
                    TotalGrams = item.CookedWeightGrams ?? RecipeServingRevision.TotalGrams(
                        item.Steps.SelectMany(step => step.Ingredients).Select(ingredient => (ingredient.Amount, ingredient.ProductBaseUnit))),
                    CookedWeightGrams = item.CookedWeightGrams,
                    PrepTime = item.PrepTime,
                    CookTime = item.CookTime,
                    IngredientCount = item.Steps.Sum(step => step.Ingredients.Count),
                    MissingIngredientCount = item.MissingIngredientCount,
                }, actual[item.Id]);
            }
            return actual;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class QueryCapture : DbCommandInterceptor {
        public List<string> Commands { get; } = [];

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default) {
            Commands.Add(command.CommandText);
            return ValueTask.FromResult(result);
        }
    }
}

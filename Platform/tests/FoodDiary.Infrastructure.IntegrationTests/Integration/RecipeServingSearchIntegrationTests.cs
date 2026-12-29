using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteRecipes;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.ReadModel.Composition.Recipes;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class RecipeServingSearchIntegrationTests(PostgresDatabaseFixture fixture) {
    [RequiresDockerFact]
    public async Task Search_RespectsSelectedOrderWithinEachVisibleSectionAsync() {
        await using FoodDiaryDbContext context = await fixture.CreateDbContextAsync();
        var owner = User.Create("serving-order@example.test", "hash");
        var quick = Recipe.Create(owner.Id, "A", 1, prepTime: 5);
        var medium = Recipe.Create(owner.Id, "B", 1, prepTime: 10, cookTime: 10);
        var highProtein = Recipe.Create(owner.Id, "C", 1, cookTime: 30);
        quick.SetManualNutrition(280, 10, 18, 20, 0, 0);
        medium.SetManualNutrition(280, 20, 5, 20, 0, 0);
        highProtein.SetManualNutrition(280, 30, 10, 20, 0, 0);
        context.AddRange(owner, quick, medium, highProtein);
        DateTime today = new(2026, 6, 20, 12, 0, 0, DateTimeKind.Utc);
        context.Entry(quick).Property(x => x.CreatedOnUtc).CurrentValue = today;
        context.Entry(medium).Property(x => x.CreatedOnUtc).CurrentValue = today.AddDays(-1);
        context.Entry(highProtein).Property(x => x.CreatedOnUtc).CurrentValue = today.AddDays(-2);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var read = new RecipeOverviewReadService(context);
        var goals = new RecipeServingFilters(RemainingCalories: 300, RemainingProtein: 30, RemainingFat: 15, RemainingCarbs: 25);
        foreach (string sortBy in new[] { "name", "fastest", "newest" }) {
            Assert.Equal(["C", "A", "B"], await NamesAsync(sortBy, goals));
            Assert.Equal(["A", "B", "C"], await NamesAsync(sortBy, goals with { RemainingProtein = 0 }));
        }
        foreach (string sortBy in new[] { "name_desc", "slowest", "oldest" }) {
            Assert.Equal(["C", "B", "A"], await NamesAsync(sortBy, goals));
        }
        Assert.Equal(["A", "B", "C"], await NamesAsync("name", new RecipeServingFilters(RemainingCalories: 300)));
        Assert.Equal(["A", "B", "C"], await NamesAsync("name", new RecipeServingFilters(MinProteinPerServing: 10)));

        async Task<string[]> NamesAsync(string sortBy, RecipeServingFilters serving) {
            var filters = new RecipeQueryFilters(Search: null, SortBy: sortBy, Serving: serving);
            (IReadOnlyList<RecipeOverviewReadItem> rows, _) = await read.GetPagedAsync(UserId.Empty, includePublic: true, 1, 10, filters);
            return [.. rows.Select(row => row.Name)];
        }
    }

    [RequiresDockerFact]
    public async Task Search_UsesCurrentIngredientsAndYieldBeforeSortingPagingAndFavoritesAsync() {
        await using FoodDiaryDbContext context = await fixture.CreateDbContextAsync();
        var owner = User.Create("serving-owner@example.test", "hash");
        var viewer = User.Create("serving-viewer@example.test", "hash");
        var product = Product.Create(owner.Id, "Source", MeasurementUnit.G, 100, 100, 200, 20, 7, 14, 1, 0, visibility: Visibility.Public);
        var computed = Recipe.Create(owner.Id, "B", 2, visibility: Visibility.Public);
        computed.AddStep(1, "Mix").AddProductIngredient(product.Id, ProductUnitQuantity.FromUnits(300));
        computed.ApplyComputedNutrition(9999, 8, 12, 12, 1, 0);
        var lowProtein = Recipe.Create(owner.Id, "A", 1, visibility: Visibility.Public);
        lowProtein.SetManualNutrition(290, 25, 14, 14, 2, 0);
        var extraFat = Recipe.Create(owner.Id, "C", 2, visibility: Visibility.Public);
        extraFat.SetManualNutrition(600, 62, 36, 10, 2, 0);
        var above = Recipe.Create(owner.Id, "D", 2, visibility: Visibility.Public);
        above.SetManualNutrition(601, 64, 10, 20, 2, 0);
        var incomplete = Recipe.Create(owner.Id, "E", 1, visibility: Visibility.Public);
        incomplete.AddStep(1, "Mix").AddTextIngredient("Spices");
        incomplete.ApplyComputedNutrition(100, 30, 0, 0, 0, 0);
        var hidden = Recipe.Create(viewer.Id, "F", 1, visibility: Visibility.Private);
        hidden.SetManualNutrition(250, 30, 10, 10, 1, 0);
        context.AddRange(owner, viewer, product, computed, lowProtein, extraFat, above, incomplete, hidden,
            FavoriteRecipe.Create(viewer.Id, computed.Id), FavoriteRecipe.Create(viewer.Id, hidden.Id), FavoriteRecipe.Create(owner.Id, lowProtein.Id));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var read = new RecipeOverviewReadService(context);
        var filters = new RecipeQueryFilters(Search: null, SortBy: "name",
            Serving: new RecipeServingFilters(RemainingCalories: 300, RemainingProtein: 30, RemainingFat: 15, RemainingCarbs: 25));
        Recipe[] expected = [computed, lowProtein, extraFat];
        for (int index = 0; index < expected.Length; index++) {
            (IReadOnlyList<RecipeOverviewReadItem> rows, int count) = await read.GetPagedAsync(UserId.Empty, includePublic: true, index + 1, 1, filters);
            Assert.Equal(3, count);
            Assert.Equal(expected[index].Id, Assert.Single(rows).Id);
        }

        (IReadOnlyList<RecipeOverviewReadItem> manual, int total) = await read.GetPagedAsync(UserId.Empty, includePublic: true, 1, 10,
            filters with { Serving = new RecipeServingFilters(MaxCaloriesPerServing: 300, MinProteinPerServing: 30) });
        Assert.Equal(2, total);
        Assert.Equal([computed.Id, extraFat.Id], manual.Select(row => row.Id));
        (IReadOnlyList<RecipeOverviewReadItem> saved, int savedTotal) = await read.GetPagedAsync(UserId.Empty, includePublic: true, 1, 10,
            filters with { FavoriteOwnerId = viewer.Id });
        Assert.Equal(1, savedTotal);
        RecipeOverviewReadItem item = Assert.Single(saved);
        Assert.Equal(computed.Id, item.Id);
        Assert.Equal(600, item.TotalCalories);
        Assert.Equal(60, item.TotalProteins);
        Assert.Empty(context.ChangeTracker.Entries());
    }
}

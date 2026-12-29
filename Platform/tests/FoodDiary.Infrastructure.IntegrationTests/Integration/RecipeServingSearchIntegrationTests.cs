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
    public async Task SmartPortions_UsesCurrentIngredientTotalsAndUniqueTieBreakerAcrossPagesAsync() {
        await using FoodDiaryDbContext context = await fixture.CreateDbContextAsync();
        var owner = User.Create("smart-ingredient@example.test", "hash");
        var source = Product.Create(owner.Id, "Ingredient", MeasurementUnit.G, 100, 100, 400, 40, 16, 32, 0, 0, visibility: Visibility.Public);
        var automatic = Recipe.Create(owner.Id, "Equal", 2);
        automatic.AddStep(1, "Prepare").AddProductIngredient(source.Id, ProductUnitQuantity.FromUnits(300));
        automatic.ApplyComputedNutrition(9999, 0, 0, 0, 0, 0);
        var manual = Recipe.Create(owner.Id, "Equal", 1);
        manual.SetManualNutrition(300, 30, 12, 24, 0, 0);
        context.AddRange(owner, source, automatic, manual);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var read = new RecipeOverviewReadService(context);
        var goals = new RecipeServingFilters(RemainingCalories: 450, RemainingProtein: 45, RemainingFat: 18, RemainingCarbs: 36,
            SmartPortions: true, SnackCalories: 145);
        var filters = new RecipeQueryFilters(Search: "Equal", SortBy: "name", Serving: goals);
        (IReadOnlyList<RecipeOverviewReadItem> first, int count) = await read.GetPagedAsync(UserId.Empty, includePublic: true, 1, 1, filters);
        (IReadOnlyList<RecipeOverviewReadItem> second, _) = await read.GetPagedAsync(UserId.Empty, includePublic: true, 2, 1, filters);
        RecipeOverviewReadItem[] page = [Assert.Single(first), Assert.Single(second)];
        Assert.Equal(2, count);
        Assert.Equal(new[] { manual.Id.Value, automatic.Id.Value }.Order(), page.Select(row => row.Id.Value));
        RecipeOverviewReadItem current = page.Single(row => row.Id == automatic.Id);
        RecipeOverviewReadItem saved = page.Single(row => row.Id == manual.Id);
        Assert.Multiple(
            () => Assert.Equal(1200, current.TotalCalories),
            () => Assert.Equal(120, current.TotalProteins),
            () => Assert.Equal(new RecipePortionSuggestion(0.75, "protein", "calories", AlternatePortions: null, AlternateReason: null),
                current.Suggestion),
            () => Assert.Equal(new RecipePortionSuggestion(1.5, "protein", "protein", 0.25, "snack"), saved.Suggestion));
    }

    [RequiresDockerFact]
    public async Task SmartPortions_SelectsOneSizePerRecipeBeforeCountingSortingAndPagingAsync() {
        await using FoodDiaryDbContext context = await fixture.CreateDbContextAsync();
        var owner = User.Create("smart-serving@example.test", "hash");
        var viewer = User.Create("smart-viewer@example.test", "hash");
        var rice = Recipe.Create(owner.Id, "Rice", 2, prepTime: 25);
        rice.SetManualNutrition(1120, 80, 32, 128, 0, 0);
        var soup = Recipe.Create(owner.Id, "Soup", 1, prepTime: 30);
        soup.SetManualNutrition(320, 24, 8, 38, 0, 0);
        var pancakes = Recipe.Create(owner.Id, "Pancakes", 1, prepTime: 15);
        pancakes.SetManualNutrition(300, 18, 12, 30, 0, 0);
        var excess = Recipe.Create(owner.Id, "Avocado", 1, prepTime: 5);
        excess.SetManualNutrition(380, 15, 34, 5, 0, 0);
        var partial = Recipe.Create(owner.Id, "Unmeasured", 1);
        partial.AddStep(1, "Cook").AddTextIngredient("Salt");
        partial.ApplyComputedNutrition(75, 2, 0, 5, 0, 0);
        var privateRecipe = Recipe.Create(viewer.Id, "Private", 1, visibility: Visibility.Private);
        privateRecipe.SetManualNutrition(300, 40, 8, 18, 0, 0);
        context.AddRange(owner, viewer, rice, soup, pancakes, excess, partial, privateRecipe,
            FavoriteRecipe.Create(viewer.Id, soup.Id), FavoriteRecipe.Create(viewer.Id, privateRecipe.Id));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var read = new RecipeOverviewReadService(context);
        var criteria = new RecipeServingFilters(RemainingCalories: 480, RemainingProtein: 30, RemainingFat: 15, RemainingCarbs: 56,
            SmartPortions: true, SnackCalories: 200);
        var filters = new RecipeQueryFilters(Search: null, SortBy: "fastest", Serving: criteria);
        var results = new List<RecipeOverviewReadItem>();
        for (int page = 1; page <= 4; page++) {
            (IReadOnlyList<RecipeOverviewReadItem> rows, int count) = await read.GetPagedAsync(UserId.Empty, includePublic: true, page, 1, filters);
            Assert.Equal(4, count);
            results.Add(Assert.Single(rows));
        }
        Assert.Equal([rice.Id, soup.Id, pancakes.Id, excess.Id], results.Select(item => item.Id));
        Assert.Multiple(
            () => Assert.Equal(new RecipePortionSuggestion(0.75, "protein", "calories", 0.25, "snack"), results[0].Suggestion),
            () => Assert.Equal(new RecipePortionSuggestion(1.25, "protein", "protein", 0.5, "snack"), results[1].Suggestion),
            () => Assert.Equal(new RecipePortionSuggestion(1, "balanced", "standard", 0.5, "snack"), results[2].Suggestion),
            () => Assert.Equal(new RecipePortionSuggestion(0.5, "energy", "energy", 0.25, "macros"), results[3].Suggestion));

        (IReadOnlyList<RecipeOverviewReadItem> reverse, _) = await read.GetPagedAsync(UserId.Empty, includePublic: true, 1, 10,
            filters with { SortBy = "name_desc" });
        Assert.Equal([soup.Id, rice.Id, pancakes.Id, excess.Id], reverse.Select(item => item.Id));
        (IReadOnlyList<RecipeOverviewReadItem> snacks, int snackCount) = await read.GetPagedAsync(UserId.Empty, includePublic: true, 1, 10,
            filters with { Serving = criteria with { Snack = true } });
        Assert.Equal(4, snackCount);
        Assert.Equal([excess.Id, pancakes.Id, rice.Id, soup.Id], snacks.Select(item => item.Id));
        foreach (RecipeOverviewReadItem snack in snacks) {
            RecipePortionSuggestion regular = Assert.IsType<RecipePortionSuggestion>(results.Single(x => x.Id == snack.Id).Suggestion);
            RecipePortionSuggestion small = Assert.IsType<RecipePortionSuggestion>(snack.Suggestion);
            Assert.Multiple(
                () => Assert.Equal(regular.AlternatePortions, small.Portions),
                () => Assert.Equal(regular.AlternateReason, small.Reason),
                () => Assert.Equal(regular.Portions, small.AlternatePortions),
                () => Assert.Equal(regular.Reason, small.AlternateReason));
        }

        (IReadOnlyList<RecipeOverviewReadItem> saved, int savedCount) = await read.GetPagedAsync(UserId.Empty, includePublic: true, 1, 10,
            filters with { FavoriteOwnerId = viewer.Id });
        Assert.Equal(1, savedCount);
        Assert.Equal(soup.Id, Assert.Single(saved).Id);
        (IReadOnlyList<RecipeOverviewReadItem> bounded, int boundedCount) = await read.GetPagedAsync(UserId.Empty, includePublic: true, 1, 10,
            filters with { Serving = criteria with { MinProteinPerServing = 30, MaxCaloriesPerServing = 400 } });
        Assert.Equal(1, boundedCount);
        Assert.Equal(new RecipePortionSuggestion(1.25, "protein", "minimum", AlternatePortions: null, AlternateReason: null), Assert.Single(bounded).Suggestion);
        (IReadOnlyList<RecipeOverviewReadItem> none, int noneCount) = await read.GetPagedAsync(UserId.Empty, includePublic: true, 1, 10,
            filters with { Serving = criteria with { RemainingCalories = 0 } });
        Assert.Multiple(
            () => Assert.Empty(none),
            () => Assert.Equal(0, noneCount),
            () => Assert.Empty(context.ChangeTracker.Entries()));
    }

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

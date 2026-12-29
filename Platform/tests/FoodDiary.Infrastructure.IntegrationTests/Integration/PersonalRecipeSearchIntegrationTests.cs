using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteRecipes;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.ReadModel.Composition.Recipes;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class PersonalRecipeSearchIntegrationTests(PostgresDatabaseFixture fixture) {
    [RequiresDockerFact]
    public async Task Photos_IncludeCoverStepAndGalleryFallbacksAndPartitionTheListBeforePagingAsync() {
        await using FoodDiaryDbContext context = await fixture.CreateDbContextAsync();
        var owner = User.Create("gallery-owner@example.test", "hash");
        var author = User.Create("gallery-author@example.test", "hash");
        var asset = ImageAsset.Create(owner.Id, "gallery/photo.webp", "https://cdn.example.test/photo.webp");
        var otherAsset = ImageAsset.Create(author.Id, "gallery/other.webp", "https://cdn.example.test/other.webp");
        var blank = Recipe.Create(owner.Id, "A", 1, visibility: Visibility.Private);
        blank.AddStep(1, "Mix");
        var cover = Recipe.Create(owner.Id, "B", 1, imageUrl: asset.Url, visibility: Visibility.Private);
        var withStep = Recipe.Create(owner.Id, "C", 1, visibility: Visibility.Private);
        withStep.AddStep(1, "Mix");
        withStep.AddStep(2, "Cook", imageUrl: asset.Url);
        var gallery = Recipe.Create(owner.Id, "D", 1, visibility: Visibility.Private);
        gallery.ReplaceImages([new RecipeImage(asset.Id, asset.Url, 0)]);
        gallery.UpdateMedia(clearImageUrl: true, clearImageAssetId: true);
        var withStepGallery = Recipe.Create(owner.Id, "E", 1, visibility: Visibility.Private);
        RecipeStep step = withStepGallery.AddStep(1, "Cook");
        step.ReplaceImages([new RecipeImage(asset.Id, asset.Url, 0)]);
        step.Update("Mix");
        var managed = Recipe.Create(owner.Id, "F", 1, visibility: Visibility.Private);
        managed.AddStep(1, "Cook", imageAssetId: asset.Id);
        var foreign = Recipe.Create(author.Id, "G", 1, visibility: Visibility.Public);
        foreign.AddStep(1, "Cook", imageAssetId: otherAsset.Id);
        context.AddRange(owner, author, asset, otherAsset, blank, cover, withStep, gallery, withStepGallery, managed, foreign);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var reader = new RecipeOverviewReadService(context);
        var filters = new RecipeQueryFilters(Search: null, HasImage: true, SortBy: "name");
        (IReadOnlyList<RecipeOverviewReadItem> photos, int total) = await reader.GetPagedAsync(owner.Id, includePublic: true, 1, 10, filters);
        Assert.Equal(5, total);
        Assert.Equal([cover.Id, withStep.Id, gallery.Id, withStepGallery.Id, managed.Id], photos.Select(row => row.Id));
        (IReadOnlyList<RecipeOverviewReadItem> withoutPhotos, int emptyCount) = await reader.GetPagedAsync(
            owner.Id, includePublic: true, 1, 10, filters with { HasImage = false });
        Assert.Equal(2, emptyCount);
        Assert.Equal([blank.Id, foreign.Id], withoutPhotos.Select(row => row.Id));
        (IReadOnlyList<RecipeOverviewReadItem> page, int filtered) = await reader.GetPagedAsync(
            owner.Id, includePublic: false, 2, 1, filters with { RecentIds = [blank.Id, withStepGallery.Id, managed.Id] });
        Assert.Equal(2, filtered);
        Assert.Equal(managed.Id, Assert.Single(page).Id);
    }

    [RequiresDockerFact]
    public async Task Recent_VisibilityAndServingFiltersPrecedeLastUsedOrderAndPagingAsync() {
        await using FoodDiaryDbContext context = await fixture.CreateDbContextAsync();
        var owner = User.Create("personal-recent@example.test", "hash");
        var author = User.Create("personal-published@example.test", "hash");
        var source = Product.Create(owner.Id, "Beans", MeasurementUnit.G, 100, 100, 200, 20, 7, 14, 1, 0, visibility: Visibility.Private);
        var computed = Recipe.Create(owner.Id, "B", 2, cookTime: 25, visibility: Visibility.Private);
        computed.AddStep(1, "Cook").AddProductIngredient(source.Id, ProductUnitQuantity.FromUnits(300));
        computed.ApplyComputedNutrition(900, 1, 2, 3, 0, 0);
        var manual = Recipe.Create(owner.Id, "A", 4, prepTime: 10, visibility: Visibility.Private);
        manual.SetManualNutrition(1200, 60, 20, 100, 0, 0);
        var lower = Recipe.Create(owner.Id, "C", 4, visibility: Visibility.Private);
        lower.SetManualNutrition(1199, 40, 15, 100, 0, 0);
        var hidden = Recipe.Create(author.Id, "Hidden", 1, visibility: Visibility.Private);
        var external = Recipe.Create(author.Id, "External", 1, visibility: Visibility.Public);
        context.AddRange(owner, author, source, computed, manual, lower, hidden, external,
            FavoriteRecipe.Create(owner.Id, hidden.Id), FavoriteRecipe.Create(owner.Id, computed.Id),
            FavoriteRecipe.Create(owner.Id, external.Id), FavoriteRecipe.Create(author.Id, lower.Id));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var reader = new RecipeOverviewReadService(context);
        Assert.Equal(3, await reader.CountOwnedAsync(owner.Id));
        var filters = new RecipeQueryFilters(Search: null, RecentIds: [hidden.Id, external.Id, lower.Id, computed.Id, manual.Id]);
        (IReadOnlyList<RecipeOverviewReadItem> owned, int count) = await reader.GetPagedAsync(owner.Id, includePublic: false, 1, 1, filters);
        Assert.Equal(3, count);
        Assert.Equal(lower.Id, Assert.Single(owned).Id);
        (IReadOnlyList<RecipeOverviewReadItem> visible, _) = await reader.GetPagedAsync(owner.Id, includePublic: true, 1, 1, filters);
        Assert.Equal(external.Id, Assert.Single(visible).Id);

        RecipeQueryFilters serving = filters with { Serving = new RecipeServingFilters(MaxCaloriesPerServing: 300, MinCaloriesPerServing: 300) };
        for (int page = 1; page <= 2; page++) {
            (IReadOnlyList<RecipeOverviewReadItem> rows, int total) = await reader.GetPagedAsync(owner.Id, includePublic: false, page, 1, serving);
            Assert.Equal(2, total);
            RecipeOverviewReadItem row = Assert.Single(rows);
            Assert.Equal(page == 1 ? computed.Id : manual.Id, row.Id);
            Assert.Equal(300, row.TotalCalories / row.Servings);
        }
        (IReadOnlyList<RecipeOverviewReadItem> fastest, _) = await reader.GetPagedAsync(owner.Id, includePublic: false, 1, 1,
            serving with { SortBy = "fastest" });
        Assert.Equal(manual.Id, Assert.Single(fastest).Id);
        (IReadOnlyList<RecipeOverviewReadItem> favorites, int favoriteCount) = await reader.GetPagedAsync(owner.Id, includePublic: true, 1, 20,
            new RecipeQueryFilters(Search: null, SortBy: "name", FavoriteOwnerId: owner.Id));
        Assert.Equal(2, favoriteCount);
        Assert.Equal([computed.Id, external.Id], favorites.Select(row => row.Id));
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task IngredientSearch_UsesVisibleSourcesAndPublishedLabelsWithoutLeakingPrivateNamesAsync() {
        await using FoodDiaryDbContext context = await fixture.CreateDbContextAsync();
        var author = User.Create("ingredient-author@example.test", "hash");
        var viewer = User.Create("ingredient-viewer@example.test", "hash");
        var source = Product.Create(author.Id, "Private 20% yogurt", MeasurementUnit.G, 100, 100, 200, 20, 7, 14, 1, 0,
            visibility: Visibility.Private);
        var nested = Recipe.Create(author.Id, "House sauce", 2, visibility: Visibility.Private);
        var meal = Recipe.Create(author.Id, "Bowl", 2, visibility: Visibility.Public);
        RecipeStep step = meal.AddStep(1, "Mix");
        step.AddProductIngredient(source.Id, ProductUnitQuantity.FromUnits(100)).SetPublicDescription("Dairy", "g");
        step.AddNestedRecipeIngredient(nested.Id, RecipeServingQuantity.FromServings(1)).SetPublicDescription("Dressing", "portion");
        step.AddTextIngredient("Walnuts");
        context.AddRange(author, viewer, source, nested, meal);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var reader = new RecipeOverviewReadService(context);
        async Task<bool> MatchesAsync(User user, string term) {
            (IReadOnlyList<RecipeOverviewReadItem> items, _) = await reader.GetPagedAsync(user.Id, includePublic: true, 1, 10,
                new RecipeQueryFilters(Search: term, SearchIngredients: true));
            return items.Any(item => item.Id == meal.Id);
        }
        Assert.True(await MatchesAsync(author, "yogurt"));
        Assert.True(await MatchesAsync(author, "%"));
        Assert.True(await MatchesAsync(author, "house SAUCE"));
        Assert.False(await MatchesAsync(viewer, "yogurt"));
        Assert.False(await MatchesAsync(viewer, "%"));
        Assert.False(await MatchesAsync(viewer, "house sauce"));
        Assert.True(await MatchesAsync(viewer, "dairy"));
        Assert.True(await MatchesAsync(viewer, "dressing"));
        Assert.True(await MatchesAsync(viewer, "walnut"));
        Assert.Empty(context.ChangeTracker.Entries());
    }
}

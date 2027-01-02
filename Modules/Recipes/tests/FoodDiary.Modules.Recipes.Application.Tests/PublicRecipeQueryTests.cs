using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Application.Queries.GetPublicRecipe;
using FoodDiary.Modules.Recipes.Application.Queries.GetPublicRecipes;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using ResultAssert = FoodDiary.Testing.Assertions.ResultAssert;
using FoodDiary.Results;

namespace FoodDiary.Modules.Recipes.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class PublicRecipeQueryTests {
    [Theory]
    [InlineData(true, true, 200d, 80d, true)]
    [InlineData(true, false, 0d, 0d, true)]
    [InlineData(true, false, 400d, null, false)]
    [InlineData(true, true, null, 80d, false)]
    [InlineData(true, true, 400d, -1d, false)]
    [InlineData(true, true, 400d, double.PositiveInfinity, false)]
    [InlineData(true, false, 400d, double.NaN, false)]
    [InlineData(false, true, 400d, null, false)]
    [InlineData(false, false, 400d, 200d, false)]
    public void Catalog_RequiresExplicitBudgetsForSmartPortions(
        bool smart, bool snack, double? calories, double? cap, bool valid) {
        var criteria = new RecipeServingFilters(RemainingCalories: calories, SmartPortions: smart, Snack: snack, SnackCalories: cap);
        var query = new GetPublicRecipesQuery(1, 20, Search: null, Category: null, MaxTotalTime: null, Serving: criteria);
        Assert.Equal(valid, new GetPublicRecipesQueryValidator().Validate(query).IsValid);
    }

    [Fact]
    public void Projection_PortionRecommendationIsSpecificToTheSearchAndDoesNotChangeTheRecipeRevision() {
        var recipe = Recipe.Create(UserId.New(), "Soup", 3);
        RecipeOverviewReadItem raw = TestRecipeOverview.From(recipe, recipe.UserId);
        var suggestion = new RecipePortionSuggestion(1.25, "protein", "protein", 0.5, "snack");
        PublicRecipeModel result = (raw with { Suggestion = suggestion }).ToPublicModel();
        Assert.Multiple(
            () => Assert.Equal(suggestion, result.Suggestion),
            () => Assert.Equal(raw.ServingRevision, result.ServingRevision),
            () => Assert.Equal(3, result.Servings),
            () => Assert.Null(raw.ToPublicModel().Suggestion));
    }

    [Fact]
    public async Task Catalog_AnonymousFavoritesCannotFallBackToAllRecipes() {
        IRecipeOverviewReadService read = Substitute.For<IRecipeOverviewReadService>();
        var query = new GetPublicRecipesQuery(1, 20, Search: null, Category: null, MaxTotalTime: null, FavoritesOnly: true);
        Result<PagedResponse<PublicRecipeModel>> result = await new GetPublicRecipesQueryHandler(read, Substitute.For<IRecipeNutritionReadService>(), new TestReadSnapshot()).Handle(query, CancellationToken.None);
        Assert.Empty(ResultAssert.Success(result).Data);
        Assert.Empty(read.ReceivedCalls());
    }

    [Fact]
    public async Task Catalog_FavoritesUseViewerForTheJoinOnlyAndForwardServingBounds() {
        var viewer = UserId.New();
        IRecipeOverviewReadService read = Substitute.For<IRecipeOverviewReadService>();
        var criteria = new RecipeServingFilters(300, 15, 250, 20, 10, 25);
        var query = new GetPublicRecipesQuery(1, 20, Search: null, Category: null, MaxTotalTime: null, Serving: criteria, FavoritesOnly: true, ViewerId: viewer.Value);
        read.GetPagedAsync(UserId.Empty, includePublic: true, 1, 20, Arg.Any<RecipeQueryFilters>(), Arg.Any<CancellationToken>())
            .Returns((Array.Empty<RecipeOverviewReadItem>(), 0));
        Result<PagedResponse<PublicRecipeModel>> result = await new GetPublicRecipesQueryHandler(read, Substitute.For<IRecipeNutritionReadService>(), new TestReadSnapshot()).Handle(query, CancellationToken.None);
        Assert.Empty(ResultAssert.Success(result).Data);
        await read.Received(1).GetPagedAsync(UserId.Empty, includePublic: true, 1, 20,
            Arg.Is<RecipeQueryFilters>(filters => filters.Serving == criteria && filters.FavoriteOwnerId == viewer), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(0d, 0d, 0d, 0d, true)]
    [InlineData(450d, null, null, null, true)]
    [InlineData(450d, 30d, 18d, 42d, true)]
    [InlineData(null, 30d, null, null, false)]
    [InlineData(-1d, 0d, 0d, 0d, false)]
    [InlineData(400d, double.NaN, 0d, 0d, false)]
    [InlineData(400d, 10d, -2d, 0d, false)]
    [InlineData(400d, 10d, 10d, double.PositiveInfinity, false)]
    public void Catalog_ValidatesServingCriteria(double? energy, double? protein, double? fat, double? carbs, bool valid) {
        var criteria = new RecipeServingFilters(500, 20, energy, protein, fat, carbs);
        var query = new GetPublicRecipesQuery(1, 20, Search: null, Category: null, MaxTotalTime: null, Serving: criteria);
        var validator = new GetPublicRecipesQueryValidator();
        Assert.Equal(valid, validator.Validate(query).IsValid);
        Assert.False(validator.Validate(query with { Serving = new RecipeServingFilters(MinProteinPerServing: -1) }).IsValid);
        Assert.False(validator.Validate(query with { Serving = new RecipeServingFilters(MaxCaloriesPerServing: double.NaN) }).IsValid);
    }

    [Theory]
    [InlineData("newest", true)]
    [InlineData("oldest", true)]
    [InlineData("slowest", true)]
    [InlineData("name_desc", true)]
    [InlineData("fastest", true)]
    [InlineData("name", true)]
    [InlineData("popular", false)]
    [InlineData("", false)]
    public void PublicCatalog_ValidatesSortOrder(string sortBy, bool valid) {
        var validator = new GetPublicRecipesQueryValidator();
        Assert.Equal(valid, validator.Validate(new GetPublicRecipesQuery(1, 20, Search: null, Category: null, MaxTotalTime: null, SortBy: sortBy)).IsValid);
    }

    [Fact]
    public void Projection_PreservesGalleryOrderAndPrefersStepGalleryOverLegacyCover() {
        var recipe = Recipe.Create(UserId.New(), "Soup", 2);
        RecipeImageReadItem[] images = [new(Guid.NewGuid(), "https://test/second"), new(Guid.NewGuid(), "https://test/first")];
        RecipeOverviewReadItem overview = TestRecipeOverview.From(recipe, recipe.UserId) with {
            AuthorName = "Dima",
            Images = images,
            Steps = [new RecipeOverviewStepReadItem(Guid.NewGuid(), 1, Title: null, "Cook", "https://test/legacy", ImageAssetId: null, []) { Images = images }],
        };
        PublicRecipeModel model = overview.ToPublicModel();
        Assert.Equal("Dima", model.AuthorName);
        Assert.Equal(images.Select(image => image.ImageUrl), model.Images, StringComparer.Ordinal);
        Assert.Equal(images.Select(image => image.ImageUrl), Assert.Single(model.Steps).Images, StringComparer.Ordinal);
        PublicRecipeModel noImages = (overview with { Steps = [overview.Steps[0] with { Images = [], ImageUrl = null }] }).ToPublicModel();
        Assert.Empty(Assert.Single(noImages.Steps).Images);
    }

    [Theory]
    [InlineData(Visibility.Private, false)]
    [InlineData(Visibility.Public, true)]
    public async Task Detail_AlwaysUsesAnonymousVisibility(Visibility visibility, bool expectedSuccess) {
        var recipe = Recipe.Create(UserId.New(), "Soup", 2, visibility: visibility);
        IRecipeOverviewReadService read = Substitute.For<IRecipeOverviewReadService>();
        read.GetByIdsWithUsageAsync(Arg.Any<IEnumerable<RecipeId>>(), UserId.Empty, includePublic: true, Arg.Any<CancellationToken>())
            .Returns(new Dictionary<RecipeId, RecipeOverviewReadItem> { [recipe.Id] = TestRecipeOverview.From(recipe, recipe.UserId) });
        IRecipeNutritionReadService nutrition = Substitute.For<IRecipeNutritionReadService>();
        GetPublicRecipeQueryHandler handler = new(read, nutrition, new TestReadSnapshot());

        Result<PublicRecipeModel> result = await handler.Handle(new GetPublicRecipeQuery(recipe.Id.Value, recipe.UserId.Value), CancellationToken.None);

        Assert.Equal(expectedSuccess, result.IsSuccess);
        Assert.Empty(nutrition.ReceivedCalls());
        await read.Received(1).GetByIdsWithUsageAsync(Arg.Any<IEnumerable<RecipeId>>(), UserId.Empty, includePublic: true, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Detail_EmptyIdIsNotFoundWithoutQuery() {
        IRecipeOverviewReadService read = Substitute.For<IRecipeOverviewReadService>();
        GetPublicRecipeQueryHandler handler = new(read, Substitute.For<IRecipeNutritionReadService>(), new TestReadSnapshot());
        Result<PublicRecipeModel> result = await handler.Handle(new GetPublicRecipeQuery(Guid.Empty), CancellationToken.None);
        Assert.True(result.IsFailure);
        Assert.Empty(read.ReceivedCalls());
    }

    [Fact]
    public async Task Catalog_PassesPaginationAndTotalTimeWithoutCurrentUser() {
        var recipe = Recipe.Create(UserId.New(), "Soup", 2);
        IRecipeOverviewReadService read = Substitute.For<IRecipeOverviewReadService>();
        read.GetPagedAsync(UserId.Empty, includePublic: true, 2, 20, Arg.Any<RecipeQueryFilters>(), Arg.Any<CancellationToken>())
            .Returns(((IReadOnlyList<RecipeOverviewReadItem>)[TestRecipeOverview.From(recipe, UserId.Empty)], 41));

        Result<PagedResponse<PublicRecipeModel>> result = await new GetPublicRecipesQueryHandler(read, Substitute.For<IRecipeNutritionReadService>(), new TestReadSnapshot())
            .Handle(new GetPublicRecipesQuery(2, 20, "Soup", "Dinner", 30, "fastest"), CancellationToken.None);

        PagedResponse<PublicRecipeModel> page = ResultAssert.Success(result);
        Assert.Multiple(() => Assert.Equal(3, page.TotalPages), () => Assert.Equal(41, page.TotalItems), () => Assert.Single(page.Data));
        await read.Received(1).GetPagedAsync(UserId.Empty, includePublic: true, 2, 20,
            Arg.Is<RecipeQueryFilters>(filter => filter.Search == "Soup" && filter.Category == "Dinner" && filter.MaxTotalTime == 30 && filter.SortBy == "fastest"), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Catalog_UsesOneViewerBatchForUnweighedRedactedServingsAndKeepsUnknownFields() {
        var viewer = UserId.New();
        IRecipeOverviewReadService read = Substitute.For<IRecipeOverviewReadService>();
        IRecipeNutritionReadService nutrition = Substitute.For<IRecipeNutritionReadService>();
        var recipe = Recipe.Create(viewer, "Soup", 2, visibility: Visibility.Public);
        RecipeOverviewReadItem first = TestRecipeOverview.From(recipe, UserId.Empty) with {
            UnknownNutrients = ProductNutrient.Proteins,
            MissingIngredientCount = 1,
            Steps = [new(Guid.NewGuid(), 1, Title: null, "Boil", ImageUrl: null, ImageAssetId: null, [HiddenIngredient() with { ProductBaseUnit = null }])],
        };
        RecipeOverviewReadItem weighed = first with { Id = RecipeId.New(), CookedWeightGrams = 200 };
        RecipeOverviewReadItem last = first with { Id = RecipeId.New() };
        read.GetPagedAsync(UserId.Empty, includePublic: true, 1, 20, Arg.Any<RecipeQueryFilters>(), Arg.Any<CancellationToken>())
            .Returns(((IReadOnlyList<RecipeOverviewReadItem>)[first, weighed, last], 3));
        nutrition.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<RecipeId>>(), viewer, Arg.Any<CancellationToken>())
            .Returns(new Dictionary<RecipeId, RecipeNutritionSnapshot> {
                [first.Id] = Snapshot(first, "first"),
                [last.Id] = Snapshot(last, "last"),
            });
        var query = new GetPublicRecipesQuery(1, 20, Search: null, Category: null, MaxTotalTime: null, ViewerId: viewer.Value);
        var handler = new GetPublicRecipesQueryHandler(read, nutrition, new TestReadSnapshot());
        IReadOnlyList<PublicRecipeModel> items = ResultAssert.Success(await handler.Handle(query, CancellationToken.None)).Data;
        Assert.Equal(["first", weighed.ServingRevision, "last"], items.Select(item => item.ServingRevision), StringComparer.Ordinal);
        Assert.All(items, item => Assert.Multiple(
            () => Assert.Equal("proteinsPerBase", Assert.Single(item.UnknownNutrients!)),
            () => Assert.Equal(1, item.MissingIngredientCount),
            () => Assert.Null(item.Steps[0].Ingredients[0].ProductId)));
        await nutrition.Received(1).GetAccessibleByIdsAsync(
            Arg.Is<IEnumerable<RecipeId>>(ids => ids.SequenceEqual(new[] { first.Id, last.Id })), viewer, Arg.Any<CancellationToken>());
        Assert.Single(nutrition.ReceivedCalls());

        static RecipeNutritionSnapshot Snapshot(RecipeOverviewReadItem item, string revision) =>
            new(item.Id, item.Name, item.ImageUrl, item.Servings, item.TotalCalories, item.TotalProteins,
                item.TotalFats, item.TotalCarbs, item.TotalFiber, item.TotalAlcohol, item.UnknownNutrients, revision);
    }

    private static RecipeOverviewIngredientReadItem HiddenIngredient() =>
        new(Id: Guid.NewGuid(), Amount: 100, ProductId: Guid.NewGuid(), ProductName: "Secret product", ProductBaseUnit: "g", ProductBaseAmount: 100,
            ProductCaloriesPerBase: 42, ProductProteinsPerBase: 1, ProductFatsPerBase: 2, ProductCarbsPerBase: 3, ProductFiberPerBase: 4, ProductAlcoholPerBase: 0,
            NestedRecipeId: null, NestedRecipeName: null, NestedRecipeServings: null, NestedRecipeTotalCalories: null, NestedRecipeTotalProteins: null,
            NestedRecipeTotalFats: null, NestedRecipeTotalCarbs: null, NestedRecipeTotalFiber: null, NestedRecipeTotalAlcohol: null, ProductIsAccessible: false);

    [Fact]
    public void Projection_HidesPrivateIngredientDetailsButPreservesTextAndGallery() {
        var recipe = Recipe.Create(UserId.New(), "Soup", 2, comment: "secret note");
        RecipeOverviewIngredientReadItem source = HiddenIngredient();
        RecipeOverviewReadItem overview = TestRecipeOverview.From(recipe, recipe.UserId) with {
            MissingIngredientCount = 2,
            Steps = [new RecipeOverviewStepReadItem(Guid.NewGuid(), 1, "Cook", "Boil", "https://example.com/step.jpg", Guid.NewGuid(),
                [source, source with { ProductId = null, ProductIsAccessible = true, TextName = "Salt", AmountText = "to taste" },
                    source with { ProductId = null, TextName = "Hidden seasoning" }])],
        };

        PublicRecipeModel result = overview.ToPublicModel();
        PublicRecipeIngredientModel hidden = result.Steps[0].Ingredients[0];
        PublicRecipeIngredientModel text = result.Steps[0].Ingredients[1];
        Assert.Multiple(
            () => Assert.False(hidden.IsAvailable), () => Assert.Null(hidden.Name), () => Assert.Null(hidden.Amount),
            () => Assert.Null(hidden.Unit), () => Assert.Null(hidden.RecipeId),
            () => Assert.Equal("Salt", text.Name), () => Assert.Equal("to taste", text.AmountText), () => Assert.Null(text.Amount),
            () => Assert.Equal("https://example.com/step.jpg", Assert.Single(result.Steps[0].Images)));
        Assert.Equal("Salt", Assert.Single(result.MissingIngredientNames));
        Assert.Empty((overview with { MissingIngredientCount = 0 }).ToPublicModel().MissingIngredientNames);
        RecipeOverviewReadItem published = overview with {
            Steps = [overview.Steps[0] with { Ingredients = [source with { PublicName = "Published flour", PublicUnit = "G" }] }],
        };
        PublicRecipeIngredientModel snapshot = published.ToPublicModel().Steps[0].Ingredients[0];
        Assert.True(snapshot.IsAvailable);
        Assert.Equal("Published flour", snapshot.Name);
        Assert.Equal(100, snapshot.Amount);
        Assert.Equal("G", snapshot.Unit);
        Assert.Null(snapshot.ProductId);
        Assert.Null(snapshot.RecipeId);
        RecipeIngredientModel draft = (published with { IsOwnedByCurrentUser = false }).ToModel().Steps[0].Ingredients[0];
        Assert.Equal("Published flour", draft.TextName);
        Assert.Equal("100 G", draft.AmountText);
        Assert.Null(draft.ProductId);
        Assert.Null(draft.ProductName);
        Assert.Null(draft.ProductCaloriesPerBase);
        RecipeIngredientModel unavailable = (overview with { IsOwnedByCurrentUser = false }).ToModel().Steps[0].Ingredients[0];
        Assert.Null(unavailable.TextName);
        Assert.Null(unavailable.AmountText);
        Assert.Null(unavailable.ProductId);
        Assert.Null(published.ToModel().Steps[0].Ingredients[0].TextName);
        PublicRecipeIngredientModel accessible = (published with {
            Steps = [overview.Steps[0] with { Ingredients = [source with { ProductIsAccessible = true }] }],
        }).ToPublicModel().Steps[0].Ingredients[0];
        Assert.Equal(source.ProductId, accessible.ProductId);
    }
}

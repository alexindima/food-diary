using FoodDiary.Mediator;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteMeals;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Commands.CorrectMeal;
using FoodDiary.Modules.Meals.Application.Commands.CreateMeal;
using FoodDiary.Modules.Meals.Application.Commands.RepeatMeal;
using FoodDiary.Modules.Meals.Application.Commands.UpdateMeal;
using FoodDiary.Modules.Meals.Application.Common;
using FoodDiary.Modules.Meals.Application.Mappings;
using FoodDiary.Modules.Meals.Application.Queries.GetMealById;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Tests;

public partial class MealsFeatureTests {
    [Fact]
    public async Task EditingRecipeGrams_UsesTheSavedPortionEvenWhenSourceIsUnavailableAsync() {
        var user = User.Create("portion@example.test", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        var recipe = RecipeId.New();
        MealItem original = meal.AddRecipe(recipe, RecipeServingQuantity.FromServings(0.5));
        original.ApplyRecipeSnapshot("Original", imageUrl: null, 2, 600, 20, 0, 0, 0, 0, totalGrams: 401.5);
        // The other line is removed. Its amount coincides with the new quantity of the original line.
        meal.AddRecipe(recipe, RecipeServingQuantity.FromServings(1.25))
            .ApplyRecipeSnapshot("Original", imageUrl: null, 2, 600, 20, 0, 0, 0, 0, totalGrams: 520);
        MealItemModel saved = Assert.Single(ToMealProjectionReadModel(meal).ToModel().Items, item => item.Id == original.Id.Value);
        Assert.Equal(1, saved.RecipeServings);
        Assert.Equal(200.75, saved.RecipeTotalGrams);
        Assert.NotNull(saved.RecipeServingRevision);
        var repository = new SingleMealRepository(meal);
        UpdateMealCommandHandler handler = UpdateMealHandler(repository,
            new MealNutritionService(new NoopProductLookupService(), new NoopRecipeLookupService()),
            new RecordingRecentItemRepository(), new RecordingCleanupService(), CreateCurrentUserAccessService(user),
            new StubDateTimeProvider(), AllowImageAssetAccessService.Instance);
        UpdateMealCommand command = UpdateMealCommand(user.Id.Value, meal,
            items: [new(ProductId: null, recipe.Value, 1.25) { ExpectedRecipeRevision = saved.RecipeServingRevision }]) with { Date = meal.Date, };

        MealModel result = ResultAssert.Success(await handler.Handle(command, CancellationToken.None));

        MealItemModel edited = Assert.Single(result.Items);
        Assert.Multiple(
            () => Assert.Equal(original.Id.Value, edited.Id),
            () => Assert.Equal(1.25, edited.Amount),
            () => Assert.Equal(200.75, edited.RecipeTotalGrams),
            () => Assert.Equal(saved.RecipeServingRevision, edited.RecipeServingRevision),
            () => Assert.Equal(375, result.TotalCalories));
    }

    [Fact]
    public async Task EditingComment_AfterRecipeGramRoundTrip_RetainsSavedServingAndSnapshotAsync() {
        var user = User.Create("serving@example.test", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        var recipe = RecipeId.New();
        const double servings = 50d / 150;
        MealItem original = meal.AddRecipe(recipe, RecipeServingQuantity.FromServings(servings));
        original.ApplyRecipeSnapshot("Original", imageUrl: null, 1, 300, 0, 0, 0, 0, 0);
        // A previous client reconstructs grams using the updated serving mass from the catalogue.
        double submitted = original.Amount * 100 / 100;
        Assert.NotEqual(servings, submitted);
        var repository = new SingleMealRepository(meal);
        UpdateMealCommandHandler handler = UpdateMealHandler(repository,
            new MealNutritionService(new NoopProductLookupService(), new NoopRecipeLookupService()),
            new RecordingRecentItemRepository(), new RecordingCleanupService(), CreateCurrentUserAccessService(user),
            new StubDateTimeProvider(), AllowImageAssetAccessService.Instance);
        UpdateMealCommand command = UpdateMealCommand(user.Id.Value, meal,
            items: [new(ProductId: null, recipe.Value, submitted)]) with { Date = meal.Date, };

        MealModel result = ResultAssert.Success(await handler.Handle(command, CancellationToken.None));

        MealItemModel item = Assert.Single(result.Items);
        Assert.Multiple(
            () => Assert.Equal(original.Id.Value, item.Id),
            () => Assert.Equal(servings, item.Amount),
            () => Assert.Equal(100, result.TotalCalories),
            () => Assert.Equal("Original", item.RecipeName));
    }

    [Theory]
    [InlineData(1, 1.0000000000000004)]
    [InlineData(0.0000000001, 0.0000000002)]
    public async Task EditingRecipeQuantity_OutsideOneRepresentableStep_RechecksVisibilityAsync(double saved, double submitted) {
        var user = User.Create("serving@example.test", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        var recipe = RecipeId.New();
        MealItem original = meal.AddRecipe(recipe, RecipeServingQuantity.FromServings(saved));
        original.ApplyRecipeSnapshot("Original", imageUrl: null, 1, 300, 0, 0, 0, 0, 0);
        var repository = new SingleMealRepository(meal);
        UpdateMealCommandHandler handler = UpdateMealHandler(repository,
            new MealNutritionService(new NoopProductLookupService(), new NoopRecipeLookupService()),
            new RecordingRecentItemRepository(), new RecordingCleanupService(), CreateCurrentUserAccessService(user),
            new StubDateTimeProvider(), AllowImageAssetAccessService.Instance);
        UpdateMealCommand command = UpdateMealCommand(user.Id.Value, meal,
            items: [new(ProductId: null, recipe.Value, submitted)]);

        Result<MealModel> result = await handler.Handle(command, CancellationToken.None);

        Assert.Equal("Recipe.NotAccessible", result.Error.Code);
        Assert.False(repository.UpdateCalled);
    }

    [Fact]
    public async Task EditingComment_WithReorderedHiddenSources_RetainsOriginalRowsAndNutritionAsync() {
        var user = User.Create("diary@example.test", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        var product = ProductId.New();
        var recipe = RecipeId.New();
        MealItem original = meal.AddProduct(product, ProductUnitQuantity.FromUnits(120));
        original.ApplyProductSnapshot("Stored rice", imageUrl: null, MeasurementUnit.G, 100, 333, 2, 1, 40, 0, 0);
        MealItem serving = meal.AddRecipe(recipe, RecipeServingQuantity.FromServings(0.5));
        serving.ApplyRecipeSnapshot("Stored recipe", imageUrl: null, 2, 333.33, 12, 1, 22, 0, 0);
        var repository = new SingleMealRepository(meal);
        UpdateMealCommandHandler handler = UpdateMealHandler(repository,
            new MealNutritionService(new NoopProductLookupService(), new NoopRecipeLookupService()),
            new RecordingRecentItemRepository(), new RecordingCleanupService(), CreateCurrentUserAccessService(user),
            new StubDateTimeProvider(), AllowImageAssetAccessService.Instance);
        UpdateMealCommand command = UpdateMealCommand(user.Id.Value, meal,
            items: [new(ProductId: null, recipe.Value, 0.5), new(product.Value, RecipeId: null, 120)]) with { Date = meal.Date, };

        MealModel result = ResultAssert.Success(await handler.Handle(command, CancellationToken.None));

        Assert.Equal(command.Comment, result.Comment);
        // 120 g at 333 kcal per 100 g plus half of a 166.665 kcal serving, rounded only on the meal.
        Assert.Equal(482.93, result.TotalCalories);
        Assert.Equal(166.665, serving.SnapshotCaloriesPerBase!.Value, 6);
        Assert.Equal("Stored rice", result.Items.Single(item => item.Id == original.Id.Value).ProductName);
        Assert.Equal("Stored recipe", result.Items.Single(item => item.Id == serving.Id.Value).RecipeName);
    }

    [Theory]
    [InlineData(MeasurementUnit.G)]
    [InlineData(MeasurementUnit.Ml)]
    public async Task ReselectingProduct_AtSameAmountRefreshesOnlyTheChangedMeasurementAsync(MeasurementUnit unit) {
        var user = User.Create("diary@example.test", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        var product = ProductId.New();
        MealItem original = meal.AddProduct(product, ProductUnitQuantity.FromUnits(125));
        original.ApplyProductSnapshot("Original", imageUrl: null, MeasurementUnit.G, 100, 80, 0, 0, 20, 0, 0, measurementRevision: 2);
        meal.AddProduct(product, ProductUnitQuantity.FromUnits(125))
            .ApplyProductSnapshot("Older", imageUrl: null, MeasurementUnit.G, 100, 40, 0, 0, 10, 0, 0);
        var current = new ProductNutritionSnapshot(product, "Current", ImageUrl: null, unit, 100, 120, 0, 0, 30, 0, 0, ProductNutrient.None, 3);
        IProductNutritionReadService products = Substitute.For<IProductNutritionReadService>();
        products.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<ProductId>>(), user.Id, CancellationToken.None)
            .Returns(call => call.ArgAt<IEnumerable<ProductId>>(0).ToDictionary(id => id, _ => current));
        var repository = new SingleMealRepository(meal);
        UpdateMealCommandHandler handler = UpdateMealHandler(repository,
            new MealNutritionService(products, new NoopRecipeLookupService()),
            new RecordingRecentItemRepository(), new RecordingCleanupService(), CreateCurrentUserAccessService(user),
            new StubDateTimeProvider(), AllowImageAssetAccessService.Instance);
        var replacement = new MealItemInput(product.Value, RecipeId: null, 125) {
            ExpectedProductRevision = 3,
            ExpectedProductUnit = unit.ToString(),
        };
        MealItemInput unchanged = replacement with { ExpectedProductRevision = 2, ExpectedProductUnit = "g" };
        UpdateMealCommand command = UpdateMealCommand(user.Id.Value, meal, items: [replacement, unchanged]);

        MealModel result = ResultAssert.Success(await handler.Handle(command, CancellationToken.None));

        Assert.Equal(250, result.TotalCalories);
        MealItemModel saved = Assert.Single(result.Items, item => item.Id == original.Id.Value);
        Assert.Equal(2, saved.ProductMeasurementRevision);
        Assert.Equal(80, saved.ProductCaloriesPerBase);
        MealItemModel refreshed = Assert.Single(result.Items, item => item.ProductMeasurementRevision == 3);
        Assert.Equal(unit.ToString(), refreshed.ProductBaseUnit);
        Assert.Equal(120, refreshed.ProductCaloriesPerBase);
    }

    [Fact]
    public async Task EditingLegacyProducts_ReservesTheExplicitUnitBeforeMatchingAnUnspecifiedUnitAsync() {
        var user = User.Create("diary@example.test", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        var product = ProductId.New();
        meal.AddProduct(product, ProductUnitQuantity.FromUnits(100))
            .ApplyProductSnapshot("By weight", imageUrl: null, MeasurementUnit.G, 100, 90, 0, 0, 0, 0, 0);
        meal.AddProduct(product, ProductUnitQuantity.FromUnits(100))
            .ApplyProductSnapshot("By volume", imageUrl: null, MeasurementUnit.Ml, 100, 70, 0, 0, 0, 0, 0);
        MealItem[] byId = [.. meal.Items.OrderBy(item => item.Id.Value)];
        var repository = new SingleMealRepository(meal);
        UpdateMealCommandHandler handler = UpdateMealHandler(repository,
            new MealNutritionService(new NoopProductLookupService(), new NoopRecipeLookupService()),
            new RecordingRecentItemRepository(), new RecordingCleanupService(), CreateCurrentUserAccessService(user),
            new StubDateTimeProvider(), AllowImageAssetAccessService.Instance);
        var legacy = new MealItemInput(product.Value, RecipeId: null, 100);
        MealItemInput specified = legacy with { ExpectedProductUnit = byId[0].SnapshotUnit };
        UpdateMealCommand command = UpdateMealCommand(user.Id.Value, meal, items: [legacy, specified]);

        MealModel result = ResultAssert.Success(await handler.Handle(command, CancellationToken.None));
        Assert.Equal(160, result.TotalCalories);

        UpdateMealCommand keepSecond = UpdateMealCommand(user.Id.Value, meal, items: [legacy with { ExpectedProductUnit = byId[1].SnapshotUnit }]);
        MealModel remaining = ResultAssert.Success(await handler.Handle(keepSecond, CancellationToken.None));
        Assert.Equal(byId[1].Id.Value, Assert.Single(remaining.Items).Id);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task EditingMeal_DoesNotReuseSnapshotForExtraOrReplacedLineAsync(bool duplicate) {
        var user = User.Create("diary@example.test", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        var product = ProductId.New();
        MealItem original = meal.AddProduct(product, ProductUnitQuantity.FromUnits(100));
        original.ApplyProductSnapshot("Saved", imageUrl: null, MeasurementUnit.G, 100, 333, 2, 1, 40, 0, 0);
        var repository = new SingleMealRepository(meal);
        UpdateMealCommandHandler handler = UpdateMealHandler(repository,
            new MealNutritionService(new NoopProductLookupService(), new NoopRecipeLookupService()),
            new RecordingRecentItemRepository(), new RecordingCleanupService(), CreateCurrentUserAccessService(user),
            new StubDateTimeProvider(), AllowImageAssetAccessService.Instance);
        var line = new MealItemInput(product.Value, RecipeId: null, 100);
        UpdateMealCommand command = UpdateMealCommand(user.Id.Value, meal,
            items: duplicate ? [line, line] : [line with { ProductId = ProductId.New().Value }]);

        Result<MealModel> result = await handler.Handle(command, CancellationToken.None);

        Assert.Equal("Product.NotAccessible", result.Error.Code);
        Assert.False(repository.UpdateCalled);
    }

    [Theory]
    [InlineData("Rejected")]
    [InlineData("rejected")]
    [InlineData("4")]
    public async Task AllEstimatesRejected_CreateAndEditFailBeforeStorageAsync(string rejected) {
        var user = User.Create("recognition@example.test", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        MealItem original = meal.AddProduct(ProductId.New(), ProductUnitQuantity.FromUnits(100));
        var repository = new SingleMealRepository(meal);
        IMealAchievementEvaluationRequest outbox = Substitute.For<IMealAchievementEvaluationRequest>();
        var nutrition = new NoopMealNutritionService();
        var create = new CreateMealCommandHandler(repository, nutrition, new RecordingRecentItemRepository(),
            CreateCurrentUserAccessService(user), new StubDateTimeProvider(), AllowImageAssetAccessService.Instance, outbox);
        UpdateMealCommandHandler update = UpdateMealHandler(repository, nutrition,
            new RecordingRecentItemRepository(), new RecordingCleanupService(), CreateCurrentUserAccessService(user),
            new StubDateTimeProvider(), AllowImageAssetAccessService.Instance, outbox);
        MealAiSessionInput session = ValidAiSession(items: [new("Soup", NameLocal: null, 100, "g", 333, 1, 1, 1, 1, 0, Resolution: rejected)]);
        CreateMealCommand add = CreateMealCommand(user.Id.Value, items: [], aiSessions: [session]);
        UpdateMealCommand edit = UpdateMealCommand(user.Id.Value, meal, items: [], aiSessions: [session]);

        Assert.Contains((await new CreateMealCommandValidator().ValidateAsync(add)).Errors,
            error => string.Equals(error.ErrorCode, "Validation.Required", StringComparison.Ordinal));
        Assert.Contains((await new UpdateMealCommandValidator().ValidateAsync(edit)).Errors,
            error => string.Equals(error.ErrorCode, "Validation.Required", StringComparison.Ordinal));
        Assert.Equal("Validation.Required", (await create.Handle(add, CancellationToken.None)).Error.Code);
        Assert.Equal("Validation.Required", (await update.Handle(edit, CancellationToken.None)).Error.Code);
        Assert.Null(repository.LastAddedMeal);
        Assert.False(repository.UpdateCalled);
        Assert.Same(original, Assert.Single(meal.Items));
        await outbox.DidNotReceiveWithAnyArgs().EnqueueAsync(default, default);
    }

    [Fact]
    public async Task MixedEstimates_KeepZeroCalorieFoodAndIgnoreRejectedItemsAsync() {
        var user = User.Create("recognition@example.test", "hash");
        var repository = new CreatingMealRepository();
        var create = new CreateMealCommandHandler(repository,
            new MealNutritionService(new NoopProductLookupService(), new NoopRecipeLookupService()),
            new RecordingRecentItemRepository(), CreateCurrentUserAccessService(user),
            new StubDateTimeProvider(), AllowImageAssetAccessService.Instance);
        MealAiSessionInput session = ValidAiSession(items: [
            new("Soup", NameLocal: null, 100, "g", 333, 1, 1, 1, 1, 0, Resolution: "Rejected"),
            new("Water", NameLocal: null, 100, "ml", 0, 0, 0, 0, 0, 0),
        ]);
        CreateMealCommand command = CreateMealCommand(user.Id.Value, items: [], aiSessions: [session]);

        Assert.True((await new CreateMealCommandValidator().ValidateAsync(command)).IsValid);
        Assert.True((await new UpdateMealCommandValidator().ValidateAsync(
            UpdateMealCommand(user.Id.Value, Meal.Create(user.Id, DateTime.UtcNow), items: [], aiSessions: [session]))).IsValid);
        MealModel model = ResultAssert.Success(await create.Handle(command, CancellationToken.None));
        Assert.Equal(0, model.TotalCalories);
        Assert.NotNull(repository.StoredMeal);
    }

    [Fact]
    public async Task RepeatingOldMeal_WithOnlyRejectedEstimates_DoesNotCountAsNewMealAsync() {
        var user = User.Create("recognition@example.test", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        meal.AddAiSession(imageAssetId: null, AiRecognitionSource.Text, meal.Date, notes: null,
            [MealAiItemData.Create("Soup", nameLocal: null, 100, "g", 333, 1, 1, 1, 1, 0, resolution: MealAiItemResolution.Rejected)]);
        var repository = new SingleMealRepository(meal);
        RepeatMealCommandHandler repeat = RepeatMealHandler(repository, new NoopMealNutritionService(), CreateCurrentUserAccessService(user));
        var command = new RepeatMealCommand(user.Id.Value, meal.Id.Value, meal.Date.AddDays(1), MealType: null);

        Assert.Equal("Validation.Required", (await repeat.Handle(command, CancellationToken.None)).Error.Code);
        Assert.Null(repository.LastAddedMeal);
    }

    [Fact]
    public async Task SameMeal_DetailAndEditsUseTheSameVisibleTypeAndFavoriteAsync() {
        var user = User.Create("favorite@example.test", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        var product = ProductId.New();
        MealItem original = meal.AddProduct(product, ProductUnitQuantity.FromUnits(100));
        original.ApplyProductSnapshot("Vegetable", imageUrl: null, MeasurementUnit.G, 100, 100, 3, 1, 20, 3, 0);
        var favorite = FavoriteMeal.Create(user.Id, meal.Id, "Saved");
        ISender sender = CreateFavoriteSender(new StubFavoriteMealRepository([favorite], meal));
        IMealRepository repository = Substitute.For<IMealRepository>();
        repository.GetByIdAsync(meal.Id, user.Id, includeItems: true, asTracking: true, Arg.Any<CancellationToken>()).Returns(meal);
        MealProjectionReadModel projection = ToMealProjectionReadModel(meal);
        projection = projection with { Items = [Assert.Single(projection.Items) with { ProductType = ProductType.Vegetable }] };
        repository.ProjectStagedAsync(meal, Arg.Any<CancellationToken>()).Returns(projection);
        repository.GetByIdMealProjectionAsync(meal.Id, user.Id, Arg.Any<CancellationToken>()).Returns(projection);
        var nutrition = new MealNutritionService(new NoopProductLookupService(), new NoopRecipeLookupService());
        IMealAchievementEvaluationRequest outbox = Substitute.For<IMealAchievementEvaluationRequest>();
        var detail = new GetMealByIdQueryHandler(repository, sender, CreateCurrentUserAccessService(user), new TestReadSnapshot());
        var edit = new UpdateMealCommandHandler(repository, repository, nutrition, new RecordingRecentItemRepository(),
            new RecordingCleanupService(), CreateCurrentUserAccessService(user),
            new StubDateTimeProvider(), AllowImageAssetAccessService.Instance, outbox, sender);
        var correct = new CorrectMealCommandHandler(repository, repository, CreateCurrentUserAccessService(user), nutrition, outbox, sender);
        UpdateMealCommand update = UpdateMealCommand(user.Id.Value, meal,
            items: [new(product.Value, RecipeId: null, 100)]) with { Date = meal.Date, };

        MealModel read = ResultAssert.Success(await detail.Handle(new GetMealByIdQuery(user.Id.Value, meal.Id.Value), CancellationToken.None));
        MealModel edited = ResultAssert.Success(await edit.Handle(update, CancellationToken.None));
        MealModel corrected = ResultAssert.Success(await correct.Handle(new CorrectMealCommand(
            user.Id.Value, meal.Id.Value, meal.Date, meal.MealType, meal.Date, MealType: null, Portion: null), CancellationToken.None));

        foreach (MealModel model in new[] { read, edited, corrected }) {
            Assert.True(model.IsFavorite);
            Assert.Equal(favorite.Id.Value, model.FavoriteMealId);
            MealItemModel item = Assert.Single(model.Items);
            Assert.Equal(72, item.ProductQualityScore);
            Assert.Equal("green", item.ProductQualityGrade);
        }
    }
}

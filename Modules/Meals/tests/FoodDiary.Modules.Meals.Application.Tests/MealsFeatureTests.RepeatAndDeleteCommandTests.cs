using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Results;
using FoodDiary.Modules.Meals.Application.Commands.DeleteMeal;
using FoodDiary.Modules.Meals.Application.Commands.RepeatMeal;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Meals.Service.Contracts.Models;

namespace FoodDiary.Modules.Meals.Application.Tests;

public partial class MealsFeatureTests {
    [Fact]
    public void RepeatMealCommandHandler_WithoutAchievementOutbox_UsesCompatibilityConstructor() {
        IMealRepository repository = Substitute.For<IMealRepository>();

        var handler = new RepeatMealCommandHandler(
            repository,
            repository,
            Substitute.For<IMealNutritionService>(),
            Substitute.For<ICurrentUserAccessService>());

        Assert.NotNull(handler);
    }

    [Fact]
    public async Task DeleteMealCommandHandler_WithEmptyMealId_ReturnsValidationFailure() {
        DeleteMealCommandHandler handler = DeleteMealHandler(new CreatingMealRepository());

        Result result = await handler.Handle(
            new DeleteMealCommand(Guid.NewGuid(), Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("MealId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task DeleteMealCommandHandler_WhenMealIsMissing_ReturnsNotFound() {
        DeleteMealCommandHandler handler = DeleteMealHandler(new CreatingMealRepository());

        Result result = await handler.Handle(
            new DeleteMealCommand(Guid.NewGuid(), Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Meal.NotFound", result.Error.Code);
    }

    [Fact]
    public async Task DeleteMealCommandHandler_WhenMealExists_DeletesMeal() {
        var user = User.Create("delete-meal@example.com", "hash");
        var meal = Meal.Create(user.Id, new DateTime(2026, 3, 26, 12, 0, 0, DateTimeKind.Utc), MealType.Lunch);
        var repository = new SingleMealRepository(meal);
        DeleteMealCommandHandler handler = DeleteMealHandler(repository);

        Result result = await handler.Handle(
            new DeleteMealCommand(user.Id.Value, meal.Id.Value) { ExpectedRevision = meal.GetEditRevision() },
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(meal, repository.DeletedMeal);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task DeleteMealCommandHandler_WhenRevisionIsMissingOrStale_LeavesEditedMealAsync(bool missing) {
        var user = User.Create("delete-edited@example.com", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        meal.AddProduct(ProductId.New(), ProductUnitQuantity.FromUnits(120));
        var command = new DeleteMealCommand(user.Id.Value, meal.Id.Value) {
            ExpectedRevision = missing ? null : meal.GetEditRevision(),
        };
        meal.AddRecipe(RecipeId.New(), RecipeServingQuantity.FromServings(0.5));
        var repository = new SingleMealRepository(meal);

        Result result = await DeleteMealHandler(repository).Handle(command, CancellationToken.None);

        Assert.Equal(MealErrors.Changed(), ResultAssert.Failure(result));
        Assert.Null(repository.DeletedMeal);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(0.3)]
    [InlineData(5.25)]
    [InlineData(double.NaN)]
    public async Task RepeatMealCommandHandler_WhenServingsAreInvalid_DoesNotCreateMealAsync(double servings) {
        var user = User.Create("repeat-amount@example.com", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        meal.AddProduct(ProductId.New(), ProductUnitQuantity.FromUnits(80));
        var repository = new SingleMealRepository(meal);
        var command = new RepeatMealCommand(user.Id.Value, meal.Id.Value, meal.Date, MealType: null, servings);
        RepeatMealCommandHandler handler = RepeatMealHandler(repository, new NoopMealNutritionService(), CreateCurrentUserAccessService(user));

        Result<MealModel> result = await handler.Handle(command, CancellationToken.None);

        Assert.Equal("Validation.Invalid", ResultAssert.Failure(result).Code);
        Assert.Null(repository.LastAddedMeal);
    }

    [Fact]
    public async Task RepeatMealCommandHandler_WhenScalingOverflows_DoesNotAddPartialMealAsync() {
        var user = User.Create("repeat-overflow@example.com", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow);
        meal.AddProduct(ProductId.New(), ProductUnitQuantity.FromUnits(80));
        meal.AddAiSession(imageAssetId: null, AiRecognitionSource.Photo, meal.Date, notes: null, [
            MealAiItemData.Create("Rice", nameLocal: null, double.MaxValue, "g", 80, 1, 0, 16, 1, 0),
        ]);
        var repository = new SingleMealRepository(meal);
        RepeatMealCommandHandler handler = RepeatMealHandler(repository, new NoopMealNutritionService(), CreateCurrentUserAccessService(user));

        Result<MealModel> result = await handler.Handle(
            new RepeatMealCommand(user.Id.Value, meal.Id.Value, meal.Date, MealType: null, Servings: 2),
            CancellationToken.None);

        Assert.Equal("Validation.Invalid", ResultAssert.Failure(result).Code);
        Assert.Null(repository.LastAddedMeal);
    }

    [Fact]
    public async Task RepeatMealCommandHandler_UsesSnapshotAndRejectsSubsequentEditsAsync() {
        var user = User.Create("repeat-preview@example.com", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow, MealType.Lunch, "Private", "https://example.com/cover", ImageAssetId.New(), 1, 5);
        MealItem product = meal.AddProduct(ProductId.New(), ProductUnitQuantity.FromUnits(200));
        product.ApplyProductSnapshot("Apple", imageUrl: null, MeasurementUnit.G, 100, 52, 1, 2, 3, 4, 0);
        MealItem recipe = meal.AddRecipe(RecipeId.New(), RecipeServingQuantity.FromServings(1.5));
        recipe.ApplyRecipeSnapshot("Pie", imageUrl: null, 3, 600, 8, 4, 20, 2, 0);
        var repository = new SingleMealRepository(meal);
        var command = new RepeatMealCommand(user.Id.Value, meal.Id.Value, meal.Date.AddDays(1), MealType: null, 1.25, meal.GetEditRevision());
        RepeatMealCommandHandler handler = RepeatMealHandler(repository,
            new MealNutritionService(new NoopProductLookupService(), new NoopRecipeLookupService()), CreateCurrentUserAccessService(user));

        ResultAssert.Success(await handler.Handle(command, CancellationToken.None));
        Meal copy = Assert.IsType<Meal>(repository.LastAddedMeal);
        Assert.Multiple(
            () => Assert.Equal(250, copy.Items.Single(item => item.IsProduct).Amount),
            () => Assert.Equal(1.875, copy.Items.Single(item => item.IsRecipe).Amount),
            () => Assert.Equal(505, copy.TotalCalories),
            () => Assert.Equal(MealType.Lunch, copy.MealType),
            () => Assert.Null(copy.Comment),
            () => Assert.Null(copy.ImageUrl),
            () => Assert.Null(copy.ImageAssetId),
            () => Assert.Equal(0, copy.PreMealSatietyLevel),
            () => Assert.Equal(0, copy.PostMealSatietyLevel),
            () => Assert.Equal(command.ExpectedRevision, meal.GetEditRevision()));

        meal.UpdateComment("Changed since preview");
        Assert.Equal(MealErrors.Changed(), ResultAssert.Failure(await handler.Handle(command, CancellationToken.None)));
        Assert.Same(copy, repository.LastAddedMeal);
    }

    [Theory]
    [InlineData(true, 250)]
    [InlineData(false, 400)]
    public async Task RepeatMealCommandHandler_LegacyRecipeUsesAuthorizedServingAndKeepsManualTotalsAsync(
        bool automatic, double calories) {
        var user = User.Create("repeat-legacy@example.com", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow, MealType.Lunch);
        var recipe = new RecipeNutritionSnapshot(RecipeId.New(), "Soup", ImageUrl: null, 3, 500, 30, 9, 54, TotalFiber: null, 0,
            ProductNutrient.Fiber, "current") { TotalGrams = 900 };
        MealItem original = meal.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1.5));
        meal.ApplyNutrition(new MealNutritionUpdate(calories, 15, 4.5, 27, 0, 0, automatic));
        IRecipeNutritionReadService recipes = Substitute.For<IRecipeNutritionReadService>();
        recipes.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<RecipeId>>(), user.Id, CancellationToken.None)
            .Returns(call => call.ArgAt<IEnumerable<RecipeId>>(0).ToDictionary(id => id, _ => recipe));
        var nutrition = new MealNutritionService(new NoopProductLookupService(), recipes);
        var repository = new SingleMealRepository(meal);
        RepeatMealCommandHandler handler = RepeatMealHandler(repository, nutrition, CreateCurrentUserAccessService(user));
        var command = new RepeatMealCommand(user.Id.Value, meal.Id.Value, meal.Date.AddDays(1), MealType: null, 1.5, meal.GetEditRevision());

        ResultAssert.Success(await handler.Handle(command, CancellationToken.None));

        Meal copy = Assert.IsType<Meal>(repository.LastAddedMeal);
        MealItem item = Assert.Single(copy.Items);
        Assert.Multiple(
            () => Assert.Equal(2.25, item.Amount),
            () => Assert.Equal(automatic, copy.IsNutritionAutoCalculated),
            () => Assert.Equal(calories * 1.5, copy.TotalCalories),
            () => Assert.Equal(22.5, copy.TotalProteins),
            () => Assert.Equal(ProductNutrient.Fiber, item.SnapshotUnknownNutrients),
            () => Assert.True(item.HasNutritionSnapshot),
            () => Assert.False(original.HasNutritionSnapshot),
            () => Assert.Equal(command.ExpectedRevision, meal.GetEditRevision()));

        // A new entry still requires an explicit current serving revision.
        var fresh = Meal.Create(user.Id, meal.Date);
        MealItem unsaved = fresh.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1));
        ResultAssert.Failure(await nutrition.CalculateAsync(fresh, user.Id), "Recipe.ServingConflict");
        unsaved.ExpectRecipeServing("stale");
        ResultAssert.Failure(await nutrition.CalculateAsync(fresh, user.Id), "Recipe.ServingConflict");
        Assert.False(unsaved.HasNutritionSnapshot);
    }

    [Theory]
    [InlineData("Product.NotAccessible")]
    [InlineData("Recipe.NotAccessible")]
    public async Task RepeatMealCommandHandler_WhenNutritionFails_DoesNotAddMealOrEnqueueAchievements(string errorCode) {
        var user = User.Create("repeat-failure@example.com", "hash");
        var sourceMeal = Meal.Create(user.Id, DateTime.UtcNow.AddDays(-1));
        sourceMeal.AddProduct(ProductId.New(), ProductUnitQuantity.FromUnits(100));
        var repository = new SingleMealRepository(sourceMeal);
        IMealNutritionService nutrition = Substitute.For<IMealNutritionService>();
        var error = new Error(errorCode, "Source is no longer accessible.");
        nutrition.CalculateAsync(Arg.Any<Meal>(), user.Id, Arg.Any<CancellationToken>())
            .Returns(Result.Failure<MealNutritionSummary>(error));
        IMealAchievementEvaluationRequest outbox = Substitute.For<IMealAchievementEvaluationRequest>();
        RepeatMealCommandHandler handler = RepeatMealHandler(repository, nutrition, CreateCurrentUserAccessService(user), outbox);

        Result<MealModel> result = await handler.Handle(
            new RepeatMealCommand(user.Id.Value, sourceMeal.Id.Value, DateTime.UtcNow, MealType: null), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal(error, result.Error);
        Assert.Null(repository.LastAddedMeal);
        Assert.Empty(outbox.ReceivedCalls());
    }

    [Fact]
    public async Task RepeatMealCommandHandler_WithExistingMeal_CopiesItemsAndAppliesNutrition() {
        var user = User.Create("repeat-meal@example.com", "hash");
        var sourceMeal = Meal.Create(user.Id, new DateTime(2026, 3, 26, 12, 0, 0, DateTimeKind.Utc), MealType.Lunch);
        sourceMeal.AddProduct(ProductId.New(), ProductUnitQuantity.FromUnits(200));
        sourceMeal.AddRecipe(RecipeId.New(), RecipeServingQuantity.FromServings(1));

        var repository = new SingleMealRepository(sourceMeal);
        IMealAchievementEvaluationRequest achievementOutbox = Substitute.For<IMealAchievementEvaluationRequest>();
        RepeatMealCommandHandler handler = RepeatMealHandler(
            repository,
            new FixedMealNutritionService(new MealNutritionSummary(510, 33, 18, 47, 5, 0)),
            CreateCurrentUserAccessService(user),
            achievementOutbox);

        Result<MealModel> result = await handler.Handle(
            new RepeatMealCommand(user.Id.Value, sourceMeal.Id.Value, new DateTime(2026, 3, 27, 0, 0, 0, DateTimeKind.Utc), MealType.Dinner.ToString()),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(repository.LastAddedMeal);
        Assert.Equal(new DateTime(2026, 3, 27, 0, 0, 0, DateTimeKind.Utc), repository.LastAddedMeal.Date);
        Assert.Equal(MealType.Dinner, repository.LastAddedMeal.MealType);
        Assert.Equal(2, repository.LastAddedMeal.Items.Count);
        Assert.Equal(510, repository.LastAddedMeal.TotalCalories);
        await achievementOutbox.Received(1).EnqueueAsync(user.Id, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task RepeatMealCommandHandler_WithAiAndManualNutrition_ScalesFoodOnly() {
        var user = User.Create("repeat-ai-meal@example.com", "hash");
        var staleMealImageAssetId = ImageAssetId.New();
        var aiImageAssetId = ImageAssetId.New();
        var sourceMeal = Meal.Create(
            user.Id,
            new DateTime(2026, 3, 26, 20, 0, 0, DateTimeKind.Utc),
            MealType.Dinner,
            imageUrl: "https://example.com/stale-meal-cover.jpg",
            imageAssetId: staleMealImageAssetId);
        sourceMeal.AddAiSession(
            imageAssetId: aiImageAssetId,
            source: AiRecognitionSource.Photo,
            recognizedAtUtc: new DateTime(2026, 3, 26, 20, 1, 0, DateTimeKind.Utc),
            notes: "photo",
            items: [
                MealAiItemData.Create("Pasta", "Паста", 250, "g", 420, 14, 8, 72, 4, 0),
                MealAiItemData.Create("Toast", "Тост", 20, "g", 75, 4, 1, 12, 2, 0, resolution: MealAiItemResolution.Rejected),
            ]);
        sourceMeal.ApplyNutrition(new MealNutritionUpdate(
            TotalCalories: 430,
            TotalProteins: 15,
            TotalFats: 9,
            TotalCarbs: 73,
            TotalFiber: 4,
            TotalAlcohol: 0,
            IsAutoCalculated: false,
            ManualCalories: 430,
            ManualProteins: 15,
            ManualFats: 9,
            ManualCarbs: 73,
            ManualFiber: 4,
            ManualAlcohol: 0));

        var repository = new SingleMealRepository(sourceMeal);
        RepeatMealCommandHandler handler = RepeatMealHandler(
            repository,
            new FixedMealNutritionService(new MealNutritionSummary(0, 0, 0, 0, 0, 0)),
            CreateCurrentUserAccessService(user));

        Result<MealModel> result = await handler.Handle(
            new RepeatMealCommand(user.Id.Value, sourceMeal.Id.Value, new DateTime(2026, 3, 27, 19, 30, 0, DateTimeKind.Utc),
                MealType.Dinner.ToString(), Servings: 0.5),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(repository.LastAddedMeal);
        MealAiSession session = Assert.Single(repository.LastAddedMeal.AiSessions);
        MealAiItem item = Assert.Single(session.Items);
        Assert.Multiple(
            () => Assert.Equal("Pasta", item.NameEn),
            () => Assert.Equal(125, item.Amount),
            () => Assert.Equal(210, item.Calories),
            () => Assert.Equal(7, item.Proteins),
            () => Assert.Equal(4, item.Fats),
            () => Assert.Equal(36, item.Carbs),
            () => Assert.Equal(2, item.Fiber),
            () => Assert.Null(session.ImageAssetId),
            () => Assert.Null(session.Notes),
            () => Assert.Equal(repository.LastAddedMeal.Date, session.RecognizedAtUtc),
            () => Assert.Null(repository.LastAddedMeal.ImageUrl),
            () => Assert.Null(repository.LastAddedMeal.ImageAssetId),
            () => Assert.False(repository.LastAddedMeal.IsNutritionAutoCalculated),
            () => Assert.Equal(215, repository.LastAddedMeal.TotalCalories),
            () => Assert.Equal(215, repository.LastAddedMeal.ManualCalories),
            () => Assert.Equal(7.5, repository.LastAddedMeal.TotalProteins));
    }

    [Fact]
    public async Task RepeatMealCommandHandler_WithMissingUserId_ReturnsInvalidToken() {
        RepeatMealCommandHandler handler = RepeatMealHandler(
            new CreatingMealRepository(),
            new NoopMealNutritionService(),
            CreateCurrentUserAccessService(User.Create("user@example.com", "hash")));

        Result<MealModel> result = await handler.Handle(
            new RepeatMealCommand(UserId: null, Guid.NewGuid(), DateTime.UtcNow, MealType.Lunch.ToString()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task RepeatMealCommandHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("deleted-repeat-meal@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        RepeatMealCommandHandler handler = RepeatMealHandler(
            new CreatingMealRepository(),
            new NoopMealNutritionService(),
            CreateCurrentUserAccessService(user));

        Result<MealModel> result = await handler.Handle(
            new RepeatMealCommand(user.Id.Value, Guid.NewGuid(), DateTime.UtcNow, MealType.Lunch.ToString()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task RepeatMealCommandHandler_WithEmptyMealId_ReturnsValidationFailure() {
        var user = User.Create("repeat-empty-meal-id@example.com", "hash");
        RepeatMealCommandHandler handler = RepeatMealHandler(
            new CreatingMealRepository(),
            new NoopMealNutritionService(),
            CreateCurrentUserAccessService(user));

        Result<MealModel> result = await handler.Handle(
            new RepeatMealCommand(user.Id.Value, Guid.Empty, DateTime.UtcNow, MealType.Lunch.ToString()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("MealId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task RepeatMealCommandHandler_WhenSourceMealMissing_ReturnsNotFound() {
        var user = User.Create("repeat-missing-source@example.com", "hash");
        RepeatMealCommandHandler handler = RepeatMealHandler(
            new CreatingMealRepository(),
            new NoopMealNutritionService(),
            CreateCurrentUserAccessService(user));

        Result<MealModel> result = await handler.Handle(
            new RepeatMealCommand(user.Id.Value, Guid.NewGuid(), DateTime.UtcNow, MealType.Lunch.ToString()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Meal.NotFound", result.Error.Code);
    }

    [Fact]
    public async Task RepeatMealCommandHandler_WithInvalidMealType_ReturnsValidationFailure() {
        var user = User.Create("repeat-invalid-meal-type@example.com", "hash");
        var sourceMeal = Meal.Create(user.Id, new DateTime(2026, 3, 26, 12, 0, 0, DateTimeKind.Utc), MealType.Lunch);
        var repository = new CreatingMealRepository();
        await repository.AddAsync(sourceMeal);
        RepeatMealCommandHandler handler = RepeatMealHandler(
            repository,
            new NoopMealNutritionService(),
            CreateCurrentUserAccessService(user));

        Result<MealModel> result = await handler.Handle(
            new RepeatMealCommand(user.Id.Value, sourceMeal.Id.Value, DateTime.UtcNow, "Brunch"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("MealType", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task DeleteMealCommandHandler_WithMissingUserId_ReturnsInvalidToken() {
        DeleteMealCommandHandler handler = DeleteMealHandler(new CreatingMealRepository());

        Result result = await handler.Handle(
            new DeleteMealCommand(UserId: null, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

}

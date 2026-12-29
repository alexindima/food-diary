using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Results;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Application.Commands.DuplicateRecipe;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Recipes.Application.Models;

namespace FoodDiary.Modules.Recipes.Application.Tests.CentralRelocated;

public partial class RecipesFeatureTests {

    [Fact]
    public async Task DuplicateRecipeCommandHandler_WithEmptyRecipeId_ReturnsValidationFailure() {
        DuplicateRecipeCommandHandler handler = DuplicateRecipeHandler(new SingleRecipeRepositoryForCreate());

        Result<RecipeModel> result = await handler.Handle(
            new DuplicateRecipeCommand(Guid.NewGuid(), Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("RecipeId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task DuplicateRecipeCommandHandler_WithEmptyUserId_ReturnsInvalidToken() {
        DuplicateRecipeCommandHandler handler = DuplicateRecipeHandler(new SingleRecipeRepositoryForCreate());

        Result<RecipeModel> result = await handler.Handle(
            new DuplicateRecipeCommand(Guid.Empty, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task DuplicateRecipeCommandHandler_WhenOriginalRecipeIsMissing_ReturnsNotAccessible() {
        var user = User.Create("duplicate-recipe-missing-original@example.com", "hash");
        DuplicateRecipeCommandHandler handler = DuplicateRecipeHandler(
            new SingleRecipeRepositoryForCreate(),
            new StubUserRepository(user));

        Result<RecipeModel> result = await handler.Handle(
            new DuplicateRecipeCommand(user.Id.Value, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Recipe.NotAccessible", result.Error.Code);
    }

    [Fact]
    public async Task DuplicateRecipeCommandHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("duplicate-recipe-deleted@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        DuplicateRecipeCommandHandler handler = DuplicateRecipeHandler(
            new SingleRecipeRepositoryForCreate(),
            new StubUserRepository(user));

        Result<RecipeModel> result = await handler.Handle(
            new DuplicateRecipeCommand(user.Id.Value, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Theory]
    [InlineData(Visibility.Private)]
    [InlineData(Visibility.Public)]
    public async Task DuplicateRecipeCommandHandler_WithOwnCover_PreservesManagedAsset(Visibility visibility) {
        var user = User.Create("duplicate-recipe@example.com", "hash");
        var nestedRecipeId = RecipeId.New();
        var original = Recipe.Create(
            user.Id,
            "Original Soup",
            servings: 2,
            description: "Rich soup",
            comment: "Original note",
            category: "main_courses",
            imageUrl: "https://cdn.test/original-soup.png",
            imageAssetId: ImageAssetId.New(),
            prepTime: 15,
            cookTime: 35,
            visibility: visibility);
        RecipeStep step = original.AddStep(1, "Boil water", "Prep", "https://cdn.test/step.png", ImageAssetId.New());
        step.AddProductIngredient(ProductId.New(), ProductUnitQuantity.FromUnits(200));
        step.AddNestedRecipeIngredient(nestedRecipeId, RecipeServingQuantity.FromServings(50));

        var repository = new SingleRecipeRepository(original);
        DuplicateRecipeCommandHandler handler = DuplicateRecipeHandler(repository);

        Result<RecipeModel> result = await handler.Handle(new DuplicateRecipeCommand(user.Id.Value, original.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(repository.LastAddedRecipe);
        Assert.NotEqual(original.Id, repository.LastAddedRecipe.Id);
        Assert.Equal(visibility, original.Visibility);
        Assert.Equal(Visibility.Private, repository.LastAddedRecipe.Visibility);
        Assert.Equal(nameof(Visibility.Private), result.Value.Visibility);
        Assert.Null(result.Value.PublicationStatus);
        Assert.Equal(original.Name, repository.LastAddedRecipe.Name);
        Assert.Equal(original.ImageUrl, repository.LastAddedRecipe.ImageUrl);
        Assert.Equal(original.ImageAssetId, repository.LastAddedRecipe.ImageAssetId);
        Assert.Equal("Original note", repository.LastAddedRecipe.Comment);
        Assert.NotNull(repository.LastAddedRecipe.Steps.Single().ImageAssetId);
        Assert.Equal(user.Id, repository.LastAddedRecipe.UserId);
        Assert.Single(repository.LastAddedRecipe.Steps);
        Assert.Equal(2, repository.LastAddedRecipe.Steps.Single().Ingredients.Count);
        Assert.True(result.Value.IsOwnedByCurrentUser);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task DuplicateRecipeCommandHandler_WithAnotherUsersPublicRecipe_StripsPrivateMetadataAndManagedImages(bool managed) {
        var owner = User.Create("recipe-owner@example.com", "hash");
        var caller = User.Create("recipe-caller@example.com", "hash");
        var original = Recipe.Create(
            owner.Id,
            "Shared soup",
            servings: 2,
            comment: "Owner-only note",
            imageUrl: "https://cdn.test/public.png",
            imageAssetId: managed ? ImageAssetId.New() : null,
            visibility: Visibility.Public);
        RecipeStep step = original.AddStep(1, "Cook", imageUrl: "https://cdn.test/step.png", imageAssetId: managed ? ImageAssetId.New() : null);
        step.AddProductIngredient(ProductId.New(), ProductUnitQuantity.FromUnits(100));
        step.AddNestedRecipeIngredient(RecipeId.New(), RecipeServingQuantity.FromServings(1));
        var repository = new SingleRecipeRepository(original);
        IRecipeAchievementEvaluationRequest evaluations = Substitute.For<IRecipeAchievementEvaluationRequest>();
        DuplicateRecipeCommandHandler handler = DuplicateRecipeHandler(repository, new StubUserRepository(caller), evaluations);

        Result<RecipeModel> result = await handler.Handle(
            new DuplicateRecipeCommand(caller.Id.Value, original.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        await evaluations.Received(1).EnqueueAsync(caller.Id, CancellationToken.None);
        await evaluations.DidNotReceive().EnqueueAsync(owner.Id, Arg.Any<CancellationToken>());
        Assert.NotNull(repository.LastAddedRecipe);
        Assert.Null(repository.LastAddedRecipe.Comment);
        Assert.Equal(Visibility.Public, original.Visibility);
        Assert.Equal(Visibility.Private, repository.LastAddedRecipe.Visibility);
        Assert.Equal(nameof(Visibility.Private), result.Value.Visibility);
        Assert.Null(result.Value.PublicationStatus);
        Assert.Null(repository.LastAddedRecipe.ImageAssetId);
        Assert.Equal(managed ? null : original.ImageUrl, repository.LastAddedRecipe.ImageUrl);
        Assert.Equal(repository.LastAddedRecipe.ImageUrl, result.Value.ImageUrl);
        Assert.Equal(managed ? null : step.ImageUrl, repository.LastAddedRecipe.Steps.Single().ImageUrl);
        Assert.Null(repository.LastAddedRecipe.Steps.Single().ImageAssetId);
        Assert.Empty(repository.LastAddedRecipe.Steps.Single().Ingredients);
        Assert.Equal(caller.Id, repository.LastAddedRecipe.UserId);
    }

    [Fact]
    public async Task DuplicateRecipeCommandHandler_WhenDirectStepUrlPointsIntoAnotherUsersGallery_StripsOnlyTheManagedUrl() {
        var owner = User.Create("gallery-owner@example.test", "hash");
        var caller = User.Create("gallery-viewer@example.test", "hash");
        var original = Recipe.Create(owner.Id, "Soup", 2, visibility: Visibility.Public);
        original.ReplaceImages([new(ImageAssetId.New(), "https://test/cover", 0), new(ImageAssetId.New(), "https://test/gallery", 1)]);
        original.AddStep(1, "Cook", imageUrl: "https://test/gallery");
        original.AddStep(2, "Serve", imageUrl: "https://test/external");
        var repository = new SingleRecipeRepository(original);

        RecipeModel copy = ResultAssert.Success(await DuplicateRecipeHandler(repository, new StubUserRepository(caller))
            .Handle(new DuplicateRecipeCommand(caller.Id.Value, original.Id.Value), CancellationToken.None));

        Assert.Null(copy.ImageUrl);
        Assert.Empty(copy.Images);
        Assert.Null(copy.Steps[0].ImageUrl);
        Assert.Equal("https://test/external", copy.Steps[1].ImageUrl);
    }

    [Fact]
    public async Task DuplicateRecipeCommandHandler_WithUnorderedSteps_CopiesStepsInStepNumberOrder() {
        var user = User.Create("duplicate-ordered-steps@example.com", "hash");
        var original = Recipe.Create(user.Id, "Ordered Recipe", servings: 1);
        original.AddStep(3, "Third");
        original.AddStep(1, "First");
        original.AddStep(2, "Second");
        var repository = new SingleRecipeRepository(original);
        DuplicateRecipeCommandHandler handler = DuplicateRecipeHandler(repository);

        Result<RecipeModel> result = await handler.Handle(new DuplicateRecipeCommand(user.Id.Value, original.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(repository.LastAddedRecipe);
        Assert.Equal([1, 2, 3], [.. repository.LastAddedRecipe.Steps.Select(step => step.StepNumber)]);
    }

    [Fact]
    public async Task DuplicateRecipeCommandHandler_WithManualNutrition_CopiesManualValues() {
        var user = User.Create("duplicate-manual-recipe@example.com", "hash");
        var original = Recipe.Create(user.Id, "Manual Recipe", servings: 1);
        original.SetManualNutrition(250, 20, 8, 30, 5, 1);

        var repository = new SingleRecipeRepository(original);
        DuplicateRecipeCommandHandler handler = DuplicateRecipeHandler(repository);

        Result<RecipeModel> result = await handler.Handle(new DuplicateRecipeCommand(user.Id.Value, original.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(repository.LastAddedRecipe);
        Assert.False(repository.LastAddedRecipe.IsNutritionAutoCalculated);
        Assert.Equal(250, repository.LastAddedRecipe.ManualCalories);
        Assert.Equal(20, repository.LastAddedRecipe.ManualProteins);
        Assert.Equal(8, repository.LastAddedRecipe.ManualFats);
        Assert.Equal(30, repository.LastAddedRecipe.ManualCarbs);
        Assert.Equal(5, repository.LastAddedRecipe.ManualFiber);
        Assert.Equal(1, repository.LastAddedRecipe.ManualAlcohol);
    }

    [Fact]
    public async Task DuplicateRecipeCommandHandler_ReturnsDuplicatedRecipeWithoutReloadingBeforeCommit() {
        var user = User.Create("duplicate-no-reload@example.com", "hash");
        var original = Recipe.Create(user.Id, "Original Recipe", servings: 1);
        var repository = new SingleRecipeRepository(original);
        DuplicateRecipeCommandHandler handler = DuplicateRecipeHandler(repository);

        Result<RecipeModel> result = await handler.Handle(new DuplicateRecipeCommand(user.Id.Value, original.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("Original Recipe", result.Value.Name);
        Assert.NotNull(repository.LastAddedRecipe);
        Assert.NotEqual(original.Id.Value, result.Value.Id);
    }

}

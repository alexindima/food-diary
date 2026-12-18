using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Application.Abstractions.Common;
using FoodDiary.Domain.Primitives;
using FoodDiary.Results;
using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Tests;

public partial class UpdateRecipeCommandHandlerTests {

    [Theory]
    [InlineData(true, true, null, null)]
    [InlineData(true, false, null, null)]
    [InlineData(true, false, "https://img", null)]
    [InlineData(true, false, "https://external", "https://external")]
    [InlineData(false, false, null, "https://img")]
    public async Task Handle_WhenClearingImageAsset_PreservesOnlyIndependentUrls(
        bool managed, bool clearImageUrl, string? imageUrl, string? expectedUrl) {
        var userId = UserId.New();
        var imageAssetId = ImageAssetId.New();
        var recipe = Recipe.Create(userId, "Soup", servings: 2, imageUrl: "https://img", imageAssetId: managed ? imageAssetId : null);
        recipe.AddStep(1, "Initial step");

        IRecipeRepository repository = CreateRecipeRepository(recipe.Id, userId, recipe);
        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(
            repository,
            new NoopImageAssetCleanupService(),
            CreateUserRepository(User.Create("user@example.com", "hash")),
            AllowImageAssetAccessService.Instance,
            new AllowAllProductLookupService(),
            new AllowAllRecipeLookupService());

        UpdateRecipeCommand command = UpdateCommand(userId.Value, recipe.Id.Value, recipe) with {
            ImageUrl = imageUrl,
            ClearImageUrl = clearImageUrl,
            ClearImageAssetId = true,
        };

        Result<RecipeModel> result = await handler.Handle(command, CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error?.Code);
        Assert.Equal(expectedUrl, recipe.ImageUrl);
        Assert.Equal(expectedUrl, result.Value.ImageUrl);
        Assert.Null(recipe.ImageAssetId);
    }

    [Fact]
    public async Task Handle_WhenReplacingStepGallery_StripsReusedManagedUrlsButKeepsIndependentUrls() {
        var user = User.Create("gallery-update@example.test", "hash");
        var recipe = Recipe.Create(user.Id, "Soup", servings: 2);
        recipe.AddStep(1, "Prepare").ReplaceImages([new(ImageAssetId.New(), "https://test/managed", 0)]);
        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(
            CreateRecipeRepository(recipe.Id, user.Id, recipe),
            new NoopImageAssetCleanupService(),
            CreateUserRepository(user),
            AllowImageAssetAccessService.Instance,
            new AllowAllProductLookupService(),
            new AllowAllRecipeLookupService());
        UpdateRecipeCommand command = UpdateCommand(user.Id.Value, recipe.Id.Value, recipe, steps: [
            CreateStep(1, "Cook") with { ImageUrl = "https://test/external" },
            CreateStep(2, "Serve") with { ImageUrl = "https://test/managed" },
        ]) with {
            ImageUrl = "https://test/managed",
        };

        Result<RecipeModel> result = await handler.Handle(command, CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error?.Code);
        Assert.Null(result.Value.ImageUrl);
        Assert.Equal("https://test/external", result.Value.Steps[0].ImageUrl);
        Assert.Null(result.Value.Steps[1].ImageUrl);
    }

    [Fact]
    public async Task Handle_WhenImageAssetAccessFails_ReturnsFailure() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var recipe = Recipe.Create(userId, "Soup", servings: 2);
        recipe.AddStep(1, "Initial step");
        RecordingImageAssetAccessService imageAccess = new RecordingImageAssetAccessService()
            .WithFailure(ImageErrors.Forbidden());
        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(
            CreateRecipeRepository(recipeId, userId, recipe),
            new NoopImageAssetCleanupService(),
            CreateUserRepository(User.Create("image-fail@example.com", "hash")),
            imageAccess,
            new AllowAllProductLookupService(),
            new AllowAllRecipeLookupService());

        Result<RecipeModel> result = await handler.Handle(
            UpdateCommand(userId.Value, recipeId.Value, recipe, imageAssetId: ImageAssetId.New().Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Image.Forbidden", result.Error.Code);
    }

    [Fact]
    public async Task Handle_WhenStepImageAssetAccessFails_ReturnsFailure() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var recipe = Recipe.Create(userId, "Soup", servings: 2);
        recipe.AddStep(1, "Initial step");
        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(
            CreateRecipeRepository(recipeId, userId, recipe),
            new NoopImageAssetCleanupService(),
            CreateUserRepository(User.Create("step-image-fail@example.com", "hash")),
            new FailingNonNullImageAssetAccessService(ImageErrors.Forbidden()),
            new AllowAllProductLookupService(),
            new AllowAllRecipeLookupService());

        Result<RecipeModel> result = await handler.Handle(
            UpdateCommand(
                userId.Value,
                recipeId.Value,
                recipe,
                steps: [
                    new RecipeStepInput(
                        Order: 1,
                        Description: "Step",
                        Title: null,
                        ImageUrl: null,
                        ImageAssetId: ImageAssetId.New().Value,
                        Ingredients: []),
                ]),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Image.Forbidden", result.Error.Code);
    }

    [Fact]
    public async Task Handle_WithNewRecipeAndStepAssets_CleansOldUnusedAssets() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var oldRecipeAssetId = ImageAssetId.New();
        var oldStepAssetId = ImageAssetId.New();
        var newRecipeAssetId = ImageAssetId.New();
        var newStepAssetId = ImageAssetId.New();
        var recipe = Recipe.Create(userId, "Soup", servings: 2, imageUrl: "https://old", imageAssetId: oldRecipeAssetId);
        SetRecipeId(recipe, recipeId);
        recipe.AddStep(1, "Initial step", imageUrl: "https://old-step", imageAssetId: oldStepAssetId);
        var cleanup = new RecordingImageAssetCleanupService();
        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(
            CreateRecipeRepository(recipeId, userId, recipe),
            cleanup,
            CreateUserRepository(User.Create("user@example.com", "hash")),
            AllowImageAssetAccessService.Instance,
            new AllowAllProductLookupService(),
            new AllowAllRecipeLookupService());

        Result<RecipeModel> result = await handler.Handle(
            new UpdateRecipeCommand(
                userId.Value,
                recipeId.Value,
                Name: "Updated soup",
                Description: null,
                ClearDescription: false,
                Comment: null,
                ClearComment: false,
                Category: null,
                ClearCategory: false,
                ImageUrl: null,
                ClearImageUrl: false,
                ImageAssetId: newRecipeAssetId.Value,
                ClearImageAssetId: false,
                PrepTime: null,
                CookTime: 20,
                Servings: 2,
                Visibility: Visibility.Public.ToString(),
                CalculateNutritionAutomatically: true,
                ManualCalories: null,
                ManualProteins: null,
                ManualFats: null,
                ManualCarbs: null,
                ManualFiber: null,
                ManualAlcohol: null,
                Steps: [new RecipeStepInput(
                    Order: 1,
                    Description: "Updated step",
                    Title: "Prep",
                    ImageUrl: null,
                    ImageAssetId: newStepAssetId.Value,
                    Ingredients: [new RecipeIngredientInput(ProductId: ProductId.New().Value, NestedRecipeId: null, Amount: 100)])]) { ExpectedRevision = recipe.GetEditRevision() },
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(newRecipeAssetId, recipe.ImageAssetId);
        Assert.Equal([oldRecipeAssetId, oldStepAssetId], cleanup.RequestedAssetIds);
    }
}

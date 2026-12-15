using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Results;
using FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Tests;

public partial class UpdateRecipeCommandHandlerTests {

    [Theory]
    [InlineData(true, false)]
    [InlineData(false, true)]
    [InlineData(true, true)]
    public async Task Handle_ExplicitTimingClear_PreservesUnselectedTimeAndRecipe(bool clearPrep, bool clearCook) {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var recipe = Recipe.Create(userId, "Soup", servings: 2, prepTime: 12, cookTime: 15, visibility: Visibility.Private);
        SetRecipeId(recipe, recipeId);
        recipe.AddStep(1, "Initial step");
        RecipeStep original = Assert.Single(recipe.Steps);
        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(
            CreateRecipeRepository(recipeId, userId, recipe),
            new NoopImageAssetCleanupService(),
            CreateUserRepository(User.Create("timing-clear@example.test", "hash")),
            AllowImageAssetAccessService.Instance,
            new AllowAllProductLookupService(),
            new AllowAllRecipeLookupService());
        UpdateRecipeCommand command = UpdateCommand(userId.Value, recipeId.Value, recipe, visibility: null) with {
            Steps = null,
            PrepTime = null,
            CookTime = null,
            ClearPrepTime = clearPrep,
            ClearCookTime = clearCook,
        };

        Result<RecipeModel> result = await handler.Handle(command, CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(clearPrep ? null : (int?)12, recipe.PrepTime),
            () => Assert.Equal(clearCook ? null : (int?)15, recipe.CookTime),
            () => Assert.Equal(2, recipe.Servings),
            () => Assert.Equal(Visibility.Private, recipe.Visibility),
            () => Assert.Same(original, Assert.Single(recipe.Steps)));
    }

    [Fact]
    public async Task Handle_WithBlankVisibility_DoesNotChangeRecipeVisibility() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var recipe = Recipe.Create(userId, "Soup", servings: 2, visibility: Visibility.Private);
        SetRecipeId(recipe, recipeId);
        recipe.AddStep(1, "Initial step");
        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(
            CreateRecipeRepository(recipeId, userId, recipe),
            new NoopImageAssetCleanupService(),
            CreateUserRepository(User.Create("blank-visibility@example.com", "hash")),
            AllowImageAssetAccessService.Instance,
            new AllowAllProductLookupService(),
            new AllowAllRecipeLookupService());

        Result<RecipeModel> result = await handler.Handle(UpdateCommand(userId.Value, recipeId.Value, recipe, visibility: " "), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(Visibility.Private, recipe.Visibility);
    }

    [Fact]
    public async Task Handle_WhenPrepTimeOmitted_PreservesExistingPrepTime() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var recipe = Recipe.Create(userId, "Soup", servings: 2, prepTime: 15);
        SetRecipeId(recipe, recipeId);
        recipe.AddStep(1, "Initial step");

        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(
            CreateRecipeRepository(recipeId, userId, recipe),
            new NoopImageAssetCleanupService(),
            CreateUserRepository(User.Create("user@example.com", "hash")),
            AllowImageAssetAccessService.Instance,
            new AllowAllProductLookupService(),
            new AllowAllRecipeLookupService());

        Result<RecipeModel> result = await handler.Handle(
            new UpdateRecipeCommand(
                userId.Value,
                recipeId.Value,
                Name: "Soup",
                Description: null,
                ClearDescription: false,
                Comment: null,
                ClearComment: false,
                Category: null,
                ClearCategory: false,
                ImageUrl: null,
                ClearImageUrl: false,
                ImageAssetId: null,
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
                Steps: [CreateStep(order: 1, "Initial step")]) { ExpectedRevision = recipe.GetEditRevision() },
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(15, recipe.PrepTime);
    }

    [Fact]
    public async Task Handle_WhenUpdatedRecipeCannotBeReloaded_ReturnsInvalidData() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var recipe = Recipe.Create(userId, "Soup", servings: 2);
        SetRecipeId(recipe, recipeId);
        recipe.AddStep(1, "Initial step");
        var repository = new ReloadMissingRecipeRepository(recipeId, userId, recipe);
        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(
            repository,
            new NoopImageAssetCleanupService(),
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
                ImageAssetId: null,
                ClearImageAssetId: false,
                PrepTime: null,
                CookTime: 20,
                Servings: 2,
                Visibility: Visibility.Public.ToString(),
                CalculateNutritionAutomatically: false,
                ManualCalories: 100,
                ManualProteins: 10,
                ManualFats: 4,
                ManualCarbs: 20,
                ManualFiber: 2,
                ManualAlcohol: null,
                Steps: [CreateStep(order: 1, "Updated step")]) { ExpectedRevision = recipe.GetEditRevision() },
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Recipe.InvalidData", result.Error.Code);
        Assert.True(repository.UpdateCalled);
    }
}

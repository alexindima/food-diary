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
    [InlineData(true)]
    [InlineData(false)]
    public async Task Handle_WithEmptyComposition_ClearsAutomaticTotalsButRetainsManualInput(bool automatic) {
        var user = User.Create("empty-recipe@example.com", "hash");
        var recipe = Recipe.Create(user.Id, "Soup", servings: 2);
        recipe.AddStep(1, "Mix");
        recipe.SetManualNutrition(300, 10, 4, 6, 2, 1);
        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(
            CreateRecipeRepository(recipe.Id, user.Id, recipe),
            new NoopImageAssetCleanupService(),
            CreateUserRepository(user),
            AllowImageAssetAccessService.Instance,
            new AllowAllProductLookupService(),
            new AllowAllRecipeLookupService());

        Result<RecipeModel> result = await handler.Handle(
            UpdateCommand(user.Id.Value, recipe.Id.Value, recipe, visibility: "Private",
                calculateNutritionAutomatically: automatic, manualCalories: 250, manualProteins: 15,
                manualFats: 8, manualCarbs: 20, manualFiber: 4, manualAlcohol: 0,
                steps: [CreateStep(1, "Season") with { Ingredients = [] }]),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(automatic, recipe.IsNutritionAutoCalculated),
            () => Assert.Equal(automatic ? null : 250d, recipe.TotalCalories),
            () => Assert.Equal(automatic ? null : 15d, recipe.TotalProteins),
            () => Assert.Equal(automatic ? null : 8d, recipe.TotalFats),
            () => Assert.Equal(automatic ? null : 20d, recipe.TotalCarbs),
            () => Assert.Equal(automatic ? null : 4d, recipe.TotalFiber),
            () => Assert.Equal(automatic ? null : 0d, recipe.TotalAlcohol));
    }

    [Fact]
    public async Task Handle_WithSelfNestedRecipeIngredient_ReturnsValidationFailure() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var recipe = Recipe.Create(userId, "Soup", servings: 2);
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
                PrepTime: 0,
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
                Steps: [CreateStepWithNestedRecipe(order: 1, "Initial step", recipe)]) { ExpectedRevision = recipe.GetEditRevision() },
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("itself", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Handle_WithNestedRecipeIngredient_AddsNestedRecipeIngredient() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var nestedRecipeId = RecipeId.New();
        var recipe = Recipe.Create(userId, "Soup", servings: 2);
        SetRecipeId(recipe, recipeId);
        recipe.AddStep(1, "Initial step");
        UpdateRecipeCommandHandler handler = UpdateRecipeHandler(
            CreateRecipeRepository(recipeId, userId, recipe),
            new NoopImageAssetCleanupService(),
            CreateUserRepository(User.Create("nested-update@example.com", "hash")),
            AllowImageAssetAccessService.Instance,
            new AllowAllProductLookupService(),
            new AllowAllRecipeLookupService());

        Result<RecipeModel> result = await handler.Handle(
            UpdateCommand(
                userId.Value,
                recipeId.Value,
                recipe,
                steps: [CreateStepWithNestedRecipe(order: 1, "Updated step", CreateRecipe(userId, nestedRecipeId))]),
            CancellationToken.None);

        ResultAssert.Success(result);
        RecipeIngredient ingredient = Assert.Single(Assert.Single(recipe.Steps).Ingredients);
        Assert.Equal(nestedRecipeId, ingredient.NestedRecipeId);
    }
}

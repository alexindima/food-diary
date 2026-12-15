using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Results;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Domain.Primitives;
using FoodDiary.Nutrition.Contracts.Nutrition.Common;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Tests.CentralRelocated;

public partial class RecipesFeatureTests {
    [Theory]
    [InlineData(false, Visibility.Private, false, true)]
    [InlineData(false, Visibility.Public, true, true)]
    [InlineData(true, Visibility.Private, true, true)]
    [InlineData(true, Visibility.Private, false, false)]
    public void RecipeMutationResponse_OnlyIncludesAccessibleProductFields(
        bool sameOwner, Visibility visibility, bool visible, bool isOwnedByCurrentUser) {
        var recipeOwner = UserId.New();
        UserId productOwner = sameOwner ? recipeOwner : UserId.New();
        var productId = ProductId.New();
        var recipe = Recipe.Create(recipeOwner, "Recipe", servings: 1);
        RecipeStep step = recipe.AddStep(1, "Mix");
        step.AddProductIngredient(productId, ProductUnitQuantity.FromUnits(100));
        Assert.Single(step.Ingredients).SetProductSnapshot(new RecipeIngredientProductSnapshot(
            productId, "Ingredient", MeasurementUnit.G, 100, 200, 10, 5, 20, 4, 0, visibility) {
            OwnerUserId = productOwner.Value,
        });

        RecipeIngredientModel response = Assert.Single(Assert.Single(recipe.ToModel(0, isOwnedByCurrentUser).Steps).Ingredients);

        Assert.Equal(visible ? productId.Value : (Guid?)null, response.ProductId);
        Assert.Equal(visible ? "Ingredient" : null, response.ProductName);
        Assert.Equal(visible ? 200d : (double?)null, response.ProductCaloriesPerBase);
        Assert.Equal(productId, Assert.Single(step.Ingredients).ProductId);
    }

    [Theory]
    [InlineData(Visibility.Private, false)]
    [InlineData(Visibility.Public, true)]
    public void RecipeMutationResponse_HidesPrivateNestedRecipeFromOtherViewers(Visibility visibility, bool visible) {
        var recipeOwner = UserId.New();
        var recipe = Recipe.Create(recipeOwner, "Recipe", servings: 1, visibility: Visibility.Public);
        var nested = Recipe.Create(recipeOwner, "Nested recipe", servings: 4, visibility: visibility);
        RecipeStep step = recipe.AddStep(1, "Mix");
        step.AddNestedRecipeIngredient(nested.Id, RecipeServingQuantity.FromServings(2));
        RecipeIngredient ingredient = Assert.Single(step.Ingredients);
        typeof(RecipeIngredient).GetProperty(nameof(RecipeIngredient.NestedRecipe))!.SetValue(ingredient, nested);

        RecipeIngredientModel owner = Assert.Single(Assert.Single(recipe.ToModel(0, isOwnedByCurrentUser: true).Steps).Ingredients);
        RecipeIngredientModel viewer = Assert.Single(Assert.Single(recipe.ToModel(0, isOwnedByCurrentUser: false).Steps).Ingredients);

        Assert.Equal(nested.Id.Value, owner.NestedRecipeId);
        Assert.Equal(visible ? nested.Id.Value : (Guid?)null, viewer.NestedRecipeId);
        Assert.Equal(visible ? nested.Name : null, viewer.NestedRecipeName);
        Assert.Equal(2d, viewer.Amount);
    }

    [Fact]
    public async Task RecipeIngredientAccessValidator_WithMissingProduct_ReturnsValidationFailure() {
        Result result = await RecipeIngredientAccessValidator.EnsureIngredientsAccessibleAsync(
            [CreateRecipeStepWithProduct(order: 1, "Mix", Guid.NewGuid())],
            recipeId: null,
            UserId.New(),
            new EmptyProductLookupService(),
            new AllowAllRecipeLookupService(),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("Product", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task RecipeIngredientAccessValidator_WithSelfReference_ReturnsValidationFailure() {
        var recipeId = RecipeId.New();
        var step = new RecipeStepInput(
            Order: 1,
            Description: "Mix",
            Title: null,
            ImageUrl: null,
            ImageAssetId: null,
            Ingredients: [new RecipeIngredientInput(ProductId: null, NestedRecipeId: recipeId.Value, Amount: 1)]);

        Result result = await RecipeIngredientAccessValidator.EnsureIngredientsAccessibleAsync(
            [step],
            recipeId,
            UserId.New(),
            new AllowAllProductLookupService(),
            new AllowAllRecipeLookupService(),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("itself", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task RecipeIngredientAccessValidator_RejectsMissingOrStaleServingRevision(bool omitRevision) {
        var userId = UserId.New();
        var nested = Recipe.Create(userId, "Broth", servings: 2);
        RecipeIngredientInput observed = TestRecipeOverview.Ingredient(nested);
        nested.UpdateTimingAndServings(servings: 4);
        var lookup = new GraphRecipeLookupService([TestRecipeOverview.From(nested, userId)]);
        var step = new RecipeStepInput(1, "Mix", Title: null, ImageUrl: null, ImageAssetId: null,
            Ingredients: [omitRevision ? observed with { ExpectedRecipeRevision = null } : observed]);

        Result result = await RecipeIngredientAccessValidator.EnsureIngredientsAccessibleAsync(
            [step], recipeId: null, userId, new AllowAllProductLookupService(), lookup, CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal(RecipeErrors.ServingConflict.Code, result.Error.Code);
    }

    [Fact]
    public async Task RecipeIngredientAccessValidator_WithIndirectCycle_ReturnsValidationFailure() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var nestedRecipe = Recipe.Create(userId, "Nested", servings: 1);
        nestedRecipe.AddStep(1, "Mix").AddNestedRecipeIngredient(recipeId, RecipeServingQuantity.FromServings(1));
        var lookup = new GraphRecipeLookupService([
            TestRecipeOverview.From(nestedRecipe, userId),
        ]);
        var step = new RecipeStepInput(
            Order: 1,
            Description: "Mix",
            Title: null,
            ImageUrl: null,
            ImageAssetId: null,
            Ingredients: [TestRecipeOverview.Ingredient(nestedRecipe)]);

        Result result = await RecipeIngredientAccessValidator.EnsureIngredientsAccessibleAsync(
            [step],
            recipeId,
            userId,
            new AllowAllProductLookupService(),
            lookup,
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("circular", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task RecipeIngredientAccessValidator_WithMissingNestedRecipe_ReturnsValidationFailure() {
        var step = new RecipeStepInput(
            Order: 1,
            Description: "Mix",
            Title: null,
            ImageUrl: null,
            ImageAssetId: null,
            Ingredients: [new RecipeIngredientInput(ProductId: null, NestedRecipeId: Guid.NewGuid(), Amount: 1)]);

        Result result = await RecipeIngredientAccessValidator.EnsureIngredientsAccessibleAsync(
            [step],
            recipeId: null,
            UserId.New(),
            new AllowAllProductLookupService(),
            new EmptyRecipeLookupService(),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("Nested recipe", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task RecipeIngredientAccessValidator_WithTransitiveDependency_ValidatesWholeGraph(bool dependencyExists) {
        var userId = UserId.New();
        var editedRecipeId = RecipeId.New();
        var firstDependency = Recipe.Create(userId, "First", servings: 1);
        var secondDependency = Recipe.Create(userId, "Second", servings: 1);
        firstDependency.AddStep(1, "Mix").AddNestedRecipeIngredient(secondDependency.Id, RecipeServingQuantity.FromServings(1));
        IReadOnlyList<RecipeOverviewReadItem> recipes = dependencyExists
            ? [TestRecipeOverview.From(firstDependency, userId), TestRecipeOverview.From(secondDependency, userId)]
            : [TestRecipeOverview.From(firstDependency, userId)];
        var lookup = new GraphRecipeLookupService(recipes);
        var step = new RecipeStepInput(
            Order: 1,
            Description: "Mix",
            Title: null,
            ImageUrl: null,
            ImageAssetId: null,
            Ingredients: [TestRecipeOverview.Ingredient(firstDependency)]);

        Result result = await RecipeIngredientAccessValidator.EnsureIngredientsAccessibleAsync(
            [step],
            editedRecipeId,
            userId,
            new AllowAllProductLookupService(),
            lookup,
            CancellationToken.None);

        Assert.Equal(dependencyExists, result.IsSuccess);
        if (!dependencyExists) {
            Assert.Contains("dependency not found", result.Error.Message, StringComparison.OrdinalIgnoreCase);
        }
    }

    [Fact]
    public async Task RecipeIngredientAccessValidator_WithSharedNestedDependencyAcrossSiblings_RevisitsWithoutFailing() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var sharedDependency = Recipe.Create(userId, "Shared", servings: 1);
        var siblingWithSharedRef = Recipe.Create(userId, "Sibling", servings: 1);
        siblingWithSharedRef.AddStep(1, "Mix").AddNestedRecipeIngredient(sharedDependency.Id, RecipeServingQuantity.FromServings(1));
        var lookup = new GraphRecipeLookupService([
            TestRecipeOverview.From(siblingWithSharedRef, userId),
            TestRecipeOverview.From(sharedDependency, userId),
        ]);
        var step = new RecipeStepInput(
            Order: 1,
            Description: "Mix",
            Title: null,
            ImageUrl: null,
            ImageAssetId: null,
            Ingredients: [
                TestRecipeOverview.Ingredient(siblingWithSharedRef),
                TestRecipeOverview.Ingredient(sharedDependency),
            ]);

        Result result = await RecipeIngredientAccessValidator.EnsureIngredientsAccessibleAsync(
            [step],
            recipeId,
            userId,
            new AllowAllProductLookupService(),
            lookup,
            CancellationToken.None);

        ResultAssert.Success(result);
    }

    [Fact]
    public async Task RecipeNutritionUpdater_WhenManualNutrition_DoesNotUpdateRepository() {
        var recipe = Recipe.Create(UserId.New(), "Manual", servings: 1);
        recipe.SetManualNutrition(100, 10, 1, 2, 3, 0);
        var repository = new RecordingRecipeNutritionRepository();

        await RecipeNutritionUpdater.EnsureNutritionAsync(recipe, repository, CancellationToken.None);

        Assert.Equal(0, repository.UpdateNutritionCallCount);
    }

    [Fact]
    public async Task RecipeNutritionUpdater_WhenAutoNutritionChanged_UpdatesComputedNutrition() {
        var userId = UserId.New();
        var product = Product.Create(
            userId,
            "Ingredient",
            MeasurementUnit.G,
            100,
            defaultPortionAmount: null,
            200,
            10,
            5,
            20,
            4,
            0);
        var recipe = Recipe.Create(userId, "Auto", servings: 1);
        recipe.ApplyComputedNutrition(1, 1, 1, 1, 1, 1);
        RecipeStep step = recipe.AddStep(1, "Mix");
        step.AddProductIngredient(product.Id, ProductUnitQuantity.FromUnits(100));
        RecipeIngredient ingredient = Assert.Single(step.Ingredients);
        ingredient.SetProductSnapshot(new RecipeIngredientProductSnapshot(product.Id, product.Name, product.BaseUnit, product.BaseAmount, product.CaloriesPerBase, product.ProteinsPerBase, product.FatsPerBase, product.CarbsPerBase, product.FiberPerBase, product.AlcoholPerBase, product.Visibility));
        var repository = new RecordingRecipeNutritionRepository();

        await RecipeNutritionUpdater.EnsureNutritionAsync(recipe, repository, CancellationToken.None);

        Assert.Equal(1, repository.UpdateNutritionCallCount);
        Assert.Equal(200, recipe.TotalCalories);
        Assert.Equal(10, recipe.TotalProteins);
    }

    [Fact]
    public async Task RecipeNutritionUpdater_WhenComputedNutritionIsUnchanged_DoesNotUpdateRepository() {
        var userId = UserId.New();
        var recipe = Recipe.Create(userId, "Empty Auto", servings: 1);
        recipe.ApplyComputedNutrition(0, 0, 0, 0, 0, 0);
        var repository = new RecordingRecipeNutritionRepository();

        await RecipeNutritionUpdater.EnsureNutritionAsync(recipe, repository, CancellationToken.None);

        Assert.Equal(0, repository.UpdateNutritionCallCount);
    }

    [Theory]
    [InlineData(null, 0.01, 0.01, 1)]
    [InlineData(0.01, 0.02, 0.02, 1)]
    [InlineData(0.02, 0.01, 0.01, 1)]
    [InlineData(0.01, 0.014, 0.01, 0)]
    [InlineData(0.01, null, null, 1)]
    [InlineData(null, null, null, 0)]
    public async Task RecipeNutritionUpdater_PersistsEachRoundedChangeOnce(
        double? stored, double? amount, double? expected, int writes) {
        var recipe = Recipe.Create(UserId.New(), "Small changes", servings: 1);
        RecipeStep step = recipe.AddStep(1, "Mix");
        recipe.ApplyComputedNutrition(stored, 0, 0, 0, 0, 0);
        if (amount is { } grams) {
            var id = ProductId.New();
            RecipeIngredient ingredient = step.AddProductIngredient(id, ProductUnitQuantity.FromUnits(grams));
            ingredient.SetProductSnapshot(new RecipeIngredientProductSnapshot(
                id, "Ingredient", MeasurementUnit.G, 100, 100, 0, 0, 0, 0, 0, Visibility.Private));
        } else {
            step.AddTextIngredient("Salt");
            recipe.SetMissingIngredientCount(1);
            recipe.ApplyComputedNutrition(stored, proteins: null, fats: null, carbs: null, fiber: null, alcohol: null);
        }
        var repository = new RecordingRecipeNutritionRepository();

        await RecipeNutritionUpdater.EnsureNutritionAsync(recipe, repository, CancellationToken.None);
        await RecipeNutritionUpdater.EnsureNutritionAsync(recipe, repository, CancellationToken.None);

        Assert.Equal(expected, recipe.TotalCalories);
        Assert.Equal(writes, repository.UpdateNutritionCallCount);
    }

    [Fact]
    public void RecipeManualNutritionValidator_WhenCaloriesExceedLimit_ReturnsFailure() {
        Result<(double Calories, double Proteins, double Fats, double Carbs, double Fiber, double Alcohol)> result = RecipeManualNutritionValidator.Validate(
            ManualNutritionLimits.MaxCalories + 1,
            proteins: 10,
            fats: 5,
            carbs: 20,
            fiber: 3,
            alcohol: 0);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public void RecipeManualNutritionValidator_WhenNutrientExceedsLimit_ReturnsFailure() {
        Result<(double Calories, double Proteins, double Fats, double Carbs, double Fiber, double Alcohol)> result = RecipeManualNutritionValidator.Validate(
            calories: 200,
            ManualNutritionLimits.MaxNutrient + 1,
            fats: 5,
            carbs: 20,
            fiber: 3,
            alcohol: 0);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [ExcludeFromCodeCoverage]
    private sealed class GraphRecipeLookupService(IEnumerable<RecipeOverviewReadItem> recipes) : IRecipeLookupService {
        private readonly IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem> _recipes = recipes.ToDictionary(recipe => recipe.Id);

        public Task<IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem>> GetAccessibleByIdsAsync(
            IEnumerable<RecipeId> ids,
            UserId userId,
            CancellationToken cancellationToken = default) {
            IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem> result = ids
                .Distinct()
                .Where(_recipes.ContainsKey)
                .ToDictionary(id => id, id => _recipes[id]);
            return Task.FromResult(result);
        }
    }

}

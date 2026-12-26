using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Results;
using FoodDiary.Modules.Meals.Application.Common;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Meals.Application.Tests;

public partial class MealsFeatureTests {

    [Fact]
    public void MealItemValidator_WhenIdsAreMissing_Fails() {
        Result result = MealItemValidator.Validate(new MealItemInput(ProductId: null, RecipeId: null, 100));

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public void ManualNutritionValidator_WhenAlcoholIsNull_DefaultsToZero() {
        Result<ManualNutritionInput> result = ManualNutritionValidator.Validate(100, 10, 5, 20, 3, alcohol: null);

        ResultAssert.Success(result);
        Assert.Equal(0, result.Value.Alcohol);
    }

    [Fact]
    public void SatietyLevelValidator_WhenPreMealOutOfRange_UsesContractFieldName() {
        Result result = SatietyLevelValidator.Validate(-1, 5);

        ResultAssert.Failure(result);
        Assert.Contains("PreMealSatietyLevel", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void MealNutritionCalculator_WhenMealHasProductRecipeAndAiItems_CalculatesCombinedTotals() {
        var userId = UserId.New();
        var meal = Meal.Create(userId, DateTime.UtcNow, MealType.Lunch);

        var product = new ProductNutritionSnapshot(ProductId.New(), "Apple", ImageUrl: null, MeasurementUnit.G,
            100, 52, 0.3, 0.2, 14, 2.4, 0, ProductNutrient.None, 0);
        var recipe = new RecipeNutritionSnapshot(RecipeId.New(), "Soup", ImageUrl: null, 2,
            200, 10, 4, 20, 2, 0, ProductNutrient.None, "revision");

        meal.AddProduct(product.Id, ProductUnitQuantity.FromUnits(50));
        meal.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1));
        meal.AddAiSession(
            imageAssetId: null,
            source: AiRecognitionSource.Text,
            recognizedAtUtc: DateTime.UtcNow,
            notes: null,
            items: [
                MealAiItemData.Create("Banana", nameLocal: null, 100, "g", 89, 1.1, 0.3, 23, 2.6, 0),
            ]);

        MealNutritionSummary result = MealNutritionCalculator.Calculate(
            meal,
            new Dictionary<ProductId, ProductNutritionSnapshot> { [product.Id] = product },
            new Dictionary<RecipeId, RecipeNutritionSnapshot> { [recipe.Id] = recipe });

        Assert.Equal(215, result.Calories, 2);
        Assert.Equal(6.25, result.Proteins, 2);
        Assert.Equal(2.4, result.Fats, 2);
        Assert.Equal(40, result.Carbs, 2);
        Assert.Equal(4.8, result.Fiber, 2);
        Assert.Equal(0, result.Alcohol, 2);
    }

    [Fact]
    public void MealNutritionCalculator_WhenRecipeItemIsMissingFromLookup_IgnoresRecipeItem() {
        var userId = UserId.New();
        var meal = Meal.Create(userId, DateTime.UtcNow, MealType.Lunch);

        meal.AddRecipe(RecipeId.New(), RecipeServingQuantity.FromServings(1));

        MealNutritionSummary result = MealNutritionCalculator.Calculate(
            meal,
            new Dictionary<ProductId, ProductNutritionSnapshot>(),
            new Dictionary<RecipeId, RecipeNutritionSnapshot>());

        Assert.Equal(0, result.Calories);
        Assert.Equal(0, result.Proteins);
        Assert.Equal(0, result.Fats);
        Assert.Equal(0, result.Carbs);
        Assert.Equal(0, result.Fiber);
        Assert.Equal(0, result.Alcohol);
    }

}

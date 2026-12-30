using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Meals.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class RecipeSnapshotCompatibilityTests {
    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    public void RecipeWeight_IsCopiedWithTheServingAndInvalidReplacementsAreAtomic(double invalidWeight) {
        var meal = Meal.Create(UserId.New(), DateTime.UtcNow);
        var recipe = Recipe.Create(meal.UserId, "Recipe", servings: 2);
        MealItem original = meal.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1));
        original.ApplyRecipeSnapshot("Soup", imageUrl: null, 2, 250, 0, 0, 0, 0, 0, totalGrams: 413.5);
        MealItem copy = meal.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(0.5));
        copy.CopySourceAndSnapshotFrom(original);

        Assert.Throws<ArgumentOutOfRangeException>(() =>
            copy.ApplyRecipeSnapshot("Other", imageUrl: null, 2, 300, 0, 0, 0, 0, 0, totalGrams: invalidWeight));

        Assert.Equal(206.75, copy.SnapshotRecipeGramsPerServing);
        Assert.Equal("Soup", copy.SnapshotName);
        Assert.Equal(125, copy.SnapshotCaloriesPerBase);
        Assert.Equal(0.5, copy.Amount);
    }

    [Fact]
    public void ApplyRecipeSnapshot_ReplacesCopiedAiNutritionWithPerServingTotalsAndClearsSourceOnBarcodeScan() {
        DateTime recognizedAt = new(2026, 5, 1, 12, 30, 0, DateTimeKind.Utc);
        var meal = Meal.Create(UserId.New(), recognizedAt);
        var productId = ProductId.New();
        var recipe = Recipe.Create(meal.UserId, "Recipe", servings: 2, imageUrl: "https://img");
        RecipeStep step = recipe.AddStep(1, "Step");
        RecipeIngredient ingredient = step.AddProductIngredient(productId, ProductUnitQuantity.FromUnits(100));
        recipe.ApplyComputedNutrition(calories: 200, proteins: 20, fats: 10, carbs: 30, fiber: 4, alcohol: 2);
        MealItem source = meal.AddProduct(productId, ProductUnitQuantity.FromUnits(ingredient.Amount));
        MealItem target = meal.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(2));
        MealAiSession session = meal.AddAiSession(
            imageAssetId: null,
            AiRecognitionSource.Text,
            recognizedAt,
            notes: null,
            items: [MealAiItemData.Create("Apple", nameLocal: null, 100, "g", 52, 0.3, 0.2, 14, 2.4, 0)]);
        MealAiItem aiItem = Assert.Single(session.Items);
        Assert.Multiple(
            () => Assert.Equal(step.Id, ingredient.RecipeStepId),
            () => Assert.Equal(source.ProductId, ingredient.ProductId),
            () => Assert.Null(ingredient.NestedRecipeId),
            () => Assert.Null(ingredient.NestedRecipe),
            () => Assert.Equal(meal.Id, session.MealId),
            () => Assert.Equal(recognizedAt, session.RecognizedAtUtc),
            () => Assert.Equal(AiRecognitionSource.Text, session.Source),
            () => Assert.Equal(session.Id, aiItem.MealAiSessionId),
            () => Assert.Equal("g", aiItem.Unit),
            () => Assert.Equal(MealAiItemResolution.Accepted, aiItem.Resolution));

        source.ApplyProductSnapshot(aiItem.NameEn, imageUrl: null, MeasurementUnit.G, aiItem.Amount,
            aiItem.Calories, aiItem.Proteins, aiItem.Fats, aiItem.Carbs, aiItem.Fiber, aiItem.Alcohol);
        source.ApplySource(aiItem.Id, MealItemOrigin.AiText);
        DateTime? modified = source.ModifiedOnUtc;
        source.ApplySource(aiItem.Id, MealItemOrigin.AiText);
        target.CopySourceAndSnapshotFrom(source);

        Assert.Multiple(
            () => Assert.Equal(modified, source.ModifiedOnUtc),
            () => Assert.True(source.HasNutritionSnapshot),
            () => Assert.Equal(aiItem.Id, target.SourceAiItemId),
            () => Assert.Equal(MealItemOrigin.AiText, target.Origin),
            () => Assert.Equal("Apple", target.SnapshotName),
            () => Assert.Equal("G", target.SnapshotUnit),
            () => Assert.Equal(100, target.SnapshotBaseAmount),
            () => Assert.Equal(52, target.SnapshotCaloriesPerBase),
            () => Assert.Equal(0.3, target.SnapshotProteinsPerBase),
            () => Assert.Equal(0.2, target.SnapshotFatsPerBase),
            () => Assert.Equal(14, target.SnapshotCarbsPerBase),
            () => Assert.Equal(2.4, target.SnapshotFiberPerBase),
            () => Assert.Equal(0, target.SnapshotAlcoholPerBase));

        target.ApplyRecipeSnapshot(recipe.Name, recipe.ImageUrl, recipe.Servings, recipe.TotalCalories,
            recipe.TotalProteins, recipe.TotalFats, recipe.TotalCarbs, recipe.TotalFiber, recipe.TotalAlcohol);
        target.ApplySource(sourceAiItemId: null, MealItemOrigin.Barcode);

        Assert.Multiple(
            () => Assert.Equal(recipe.Id, target.RecipeId),
            () => Assert.Equal(2, target.Amount),
            () => Assert.True(target.HasNutritionSnapshot),
            () => Assert.Equal("Recipe", target.SnapshotName),
            () => Assert.Equal("https://img", target.SnapshotImageUrl),
            () => Assert.Equal("serving", target.SnapshotUnit),
            () => Assert.Equal(1, target.SnapshotBaseAmount),
            () => Assert.Equal(100, target.SnapshotCaloriesPerBase),
            () => Assert.Equal(10, target.SnapshotProteinsPerBase),
            () => Assert.Equal(5, target.SnapshotFatsPerBase),
            () => Assert.Equal(15, target.SnapshotCarbsPerBase),
            () => Assert.Equal(2, target.SnapshotFiberPerBase),
            () => Assert.Equal(1, target.SnapshotAlcoholPerBase),
            () => Assert.Equal(MealItemOrigin.Barcode, target.Origin),
            () => Assert.Null(target.SourceAiItemId),
            () => Assert.Equal("Apple", source.SnapshotName),
            () => Assert.Equal(aiItem.Id, source.SourceAiItemId));
    }
}

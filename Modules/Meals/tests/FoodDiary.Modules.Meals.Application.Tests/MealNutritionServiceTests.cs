using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Tests;

[ExcludeFromCodeCoverage]
public class MealNutritionServiceTests {
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ManualNutrition_RejectsInaccessibleProductAndRecipeReferences(bool recipeSource) {
        var userId = UserId.New();
        var meal = Meal.Create(userId, DateTime.UtcNow);
        if (recipeSource) {
            meal.AddRecipe(RecipeId.New(), RecipeServingQuantity.FromServings(1));
        } else {
            meal.AddProduct(ProductId.New(), ProductUnitQuantity.FromUnits(100));
        }
        Result result = await MealNutritionApplier.ApplyAsync(meal, userId, CreateService(),
            new MealNutritionInput(IsNutritionAutoCalculated: false, 600, 30, 20, 50, 5, 0), CancellationToken.None);
        ResultAssert.Failure(result);
        Assert.Contains("NotAccessible", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ManualNutrition_StoresAuthorizedSourceSnapshotWithoutReplacingManualTotals() {
        var userId = UserId.New();
        var product = new ProductNutritionSnapshot(ProductId.New(), "Rice", ImageUrl: null, MeasurementUnit.G,
            100, 130, 3, 1, 25, 2, 0, ProductNutrient.None, 0);
        var meal = Meal.Create(userId, DateTime.UtcNow);
        MealItem item = meal.AddProduct(product.Id, ProductUnitQuantity.FromUnits(200));
        MealNutritionService service = CreateService(products: new Dictionary<ProductId, ProductNutritionSnapshot> { [product.Id] = product });
        Result result = await MealNutritionApplier.ApplyAsync(meal, userId, service,
            new MealNutritionInput(IsNutritionAutoCalculated: false, 600, 30, 20, 50, 5, 0), CancellationToken.None);
        ResultAssert.Success(result);
        Assert.False(meal.IsNutritionAutoCalculated);
        Assert.Equal(600, meal.TotalCalories);
        Assert.Equal(30, meal.TotalProteins);
        Assert.True(item.HasNutritionSnapshot);
        Assert.Equal("Rice", item.SnapshotName);
    }

    [Fact]
    public async Task ProductSnapshot_PreservesPortionRevisionAndUnknownNutrientsAfterProductEdit() {
        var userId = UserId.New();
        var product = new ProductNutritionSnapshot(ProductId.New(), "Bread", ImageUrl: null, MeasurementUnit.G,
            100, 240, 8, 4, 43, 0, 0, ProductNutrient.Fiber, 3);
        var meal = Meal.Create(userId, DateTime.UtcNow);
        MealItem item = meal.AddProduct(product.Id, ProductUnitQuantity.FromUnits(25));
        item.ExpectProductMeasurement(3, "g");
        var products = new Dictionary<ProductId, ProductNutritionSnapshot> { [product.Id] = product };
        MealNutritionService service = CreateService(products);

        Assert.Equal(60, ResultAssert.Success(await service.CalculateAsync(meal, userId)).Calories);
        products[product.Id] = product with { BaseUnit = MeasurementUnit.Pcs, CaloriesPerBase = 500, MeasurementRevision = 4 };
        Assert.Equal(60, ResultAssert.Success(await service.CalculateAsync(meal, userId)).Calories);
        Assert.Equal(3, item.SnapshotProductRevision);
        Assert.Equal(ProductNutrient.Fiber, item.SnapshotUnknownNutrients);
    }

    [Theory]
    [InlineData(1, "G")]
    [InlineData(2, "Ml")]
    public async Task ProductSnapshot_RejectsChangedMeasurementBeforeApplyingAnyItem(int revision, string unit) {
        var userId = UserId.New();
        var product = new ProductNutritionSnapshot(ProductId.New(), "Sugar", ImageUrl: null, MeasurementUnit.G,
            100, 400, 0, 0, 100, 0, 0, ProductNutrient.None, 2);
        var meal = Meal.Create(userId, DateTime.UtcNow);
        meal.AddProduct(product.Id, ProductUnitQuantity.FromUnits(25)).ExpectProductMeasurement(revision, unit);
        MealNutritionService service = CreateService(new Dictionary<ProductId, ProductNutritionSnapshot> { [product.Id] = product });

        Result<MealNutritionSummary> result = await service.CalculateAsync(meal, userId);

        Assert.Equal("Product.MeasurementConflict", result.Error.Code);
        Assert.False(Assert.Single(meal.Items).HasNutritionSnapshot);
    }

    [Fact]
    public async Task HistoricalSnapshot_RemainsUsableAfterSourceBecomesInaccessible() {
        var userId = UserId.New();
        var meal = Meal.Create(userId, DateTime.UtcNow);
        MealItem item = meal.AddProduct(ProductId.New(), ProductUnitQuantity.FromUnits(200));
        item.ApplyProductSnapshot("Historical rice", imageUrl: null, MeasurementUnit.G, 100, 130, 3, 1, 25, 2, 0);
        MealNutritionSummary summary = ResultAssert.Success(await CreateService().CalculateAsync(meal, userId));
        Assert.Equal(260, summary.Calories);
        Assert.Equal("Historical rice", item.SnapshotName);
    }

    [Fact]
    public async Task CalculateAsync_WhenMealHasNoItems_ReturnsZeroNutrition() {
        var userId = UserId.New();
        var meal = Meal.Create(userId, DateTime.UtcNow, MealType.Lunch);
        MealNutritionService service = CreateService();

        Result<MealNutritionSummary> result = await service.CalculateAsync(meal, userId);

        ResultAssert.Success(result);
        Assert.Equal(0, result.Value.Calories);
        Assert.Equal(0, result.Value.Proteins);
    }

    [Fact]
    public async Task CalculateAsync_WhenProductNotAccessible_ReturnsFailure() {
        var userId = UserId.New();
        var meal = Meal.Create(userId, DateTime.UtcNow, MealType.Lunch);
        var missingProductId = ProductId.New();
        meal.AddProduct(missingProductId, ProductUnitQuantity.FromUnits(100));

        MealNutritionService service = CreateService(
            products: new Dictionary<ProductId, ProductNutritionSnapshot>());

        Result<MealNutritionSummary> result = await service.CalculateAsync(meal, userId);

        ResultAssert.Failure(result);
        Assert.Contains("NotAccessible", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task CalculateAsync_WhenRecipeNotAccessible_ReturnsFailure() {
        var userId = UserId.New();
        var meal = Meal.Create(userId, DateTime.UtcNow, MealType.Dinner);
        var missingRecipeId = RecipeId.New();
        meal.AddRecipe(missingRecipeId, RecipeServingQuantity.FromServings(1));

        MealNutritionService service = CreateService(
            recipes: new Dictionary<RecipeId, RecipeNutritionSnapshot>());

        Result<MealNutritionSummary> result = await service.CalculateAsync(meal, userId);

        ResultAssert.Failure(result);
        Assert.Contains("NotAccessible", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task CalculateAsync_WhenProductsAndRecipesExist_CalculatesCorrectly() {
        var userId = UserId.New();
        var meal = Meal.Create(userId, DateTime.UtcNow, MealType.Lunch);

        var product = new ProductNutritionSnapshot(ProductId.New(), "Rice", ImageUrl: null, MeasurementUnit.G,
            100, 130, 2.7, 0.3, 28, 0.4, 0, ProductNutrient.None, 0);
        var recipe = new RecipeNutritionSnapshot(RecipeId.New(), "Salad", ImageUrl: null, 1,
            150, 5, 10, 8, 3, 0, ProductNutrient.None, "revision");

        meal.AddProduct(product.Id, ProductUnitQuantity.FromUnits(200));
        meal.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1))
            .ExpectRecipeServing(recipe.ServingRevision);

        MealNutritionService service = CreateService(
            products: new Dictionary<ProductId, ProductNutritionSnapshot> { [product.Id] = product },
            recipes: new Dictionary<RecipeId, RecipeNutritionSnapshot> { [recipe.Id] = recipe });

        Result<MealNutritionSummary> result = await service.CalculateAsync(meal, userId);

        ResultAssert.Success(result);
        Assert.Equal(410, result.Value.Calories, 1);
        Assert.Equal(10.4, result.Value.Proteins, 1);
    }

    [Fact]
    public async Task CalculateAsync_WhenMealHasOnlyAiItems_ReturnsSuccess() {
        var userId = UserId.New();
        var meal = Meal.Create(userId, DateTime.UtcNow, MealType.Snack);
        meal.AddAiSession(
            imageAssetId: null,
            source: AiRecognitionSource.Text,
            recognizedAtUtc: DateTime.UtcNow,
            notes: null,
            items: [MealAiItemData.Create("Cookie", nameLocal: null, 50, "g", 250, 3, 12, 34, 1, 0)]);

        MealNutritionService service = CreateService();

        Result<MealNutritionSummary> result = await service.CalculateAsync(meal, userId);

        ResultAssert.Success(result);
        Assert.Equal(250, result.Value.Calories);
    }

    [Fact]
    public async Task CalculateAsync_WhenAiItemIsRejected_ExcludesItFromNutrition() {
        var userId = UserId.New();
        var meal = Meal.Create(userId, DateTime.UtcNow, MealType.Snack);
        meal.AddAiSession(
            imageAssetId: null,
            source: AiRecognitionSource.Text,
            recognizedAtUtc: DateTime.UtcNow,
            notes: null,
            items: [
                MealAiItemData.Create("Cookie", nameLocal: null, 50, "g", 250, 3, 12, 34, 1, 0),
                MealAiItemData.Create(
                    "Sauce",
                    nameLocal: null,
                    20,
                    "g",
                    100,
                    proteins: 1,
                    fats: 2,
                    carbs: 3,
                    fiber: 0,
                    alcohol: 0,
                    resolution: MealAiItemResolution.Rejected),
            ]);

        MealNutritionService service = CreateService();

        Result<MealNutritionSummary> result = await service.CalculateAsync(meal, userId);

        ResultAssert.Success(result);
        Assert.Equal(250, result.Value.Calories);
    }

    private static MealNutritionService CreateService(
        IReadOnlyDictionary<ProductId, ProductNutritionSnapshot>? products = null,
        IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot>? recipes = null) {
        return new MealNutritionService(
            CreateProductLookup(products ?? new Dictionary<ProductId, ProductNutritionSnapshot>()),
            CreateRecipeLookup(recipes ?? new Dictionary<RecipeId, RecipeNutritionSnapshot>()));
    }

    private static IProductNutritionReadService CreateProductLookup(IReadOnlyDictionary<ProductId, ProductNutritionSnapshot> products) {
        IProductNutritionReadService lookup = Substitute.For<IProductNutritionReadService>();
        lookup
            .GetAccessibleByIdsAsync(Arg.Any<IEnumerable<ProductId>>(), Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(call => (IReadOnlyDictionary<ProductId, ProductNutritionSnapshot>)
                call.ArgAt<IEnumerable<ProductId>>(0).Distinct().Where(products.ContainsKey).ToDictionary(id => id, id => products[id]));
        return lookup;
    }

    private static IRecipeNutritionReadService CreateRecipeLookup(IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot> recipes) {
        IRecipeNutritionReadService lookup = Substitute.For<IRecipeNutritionReadService>();
        lookup
            .GetAccessibleByIdsAsync(Arg.Any<IEnumerable<RecipeId>>(), Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(call => (IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot>)
                call.ArgAt<IEnumerable<RecipeId>>(0).Distinct().Where(recipes.ContainsKey).ToDictionary(id => id, id => recipes[id]));
        return lookup;
    }
}

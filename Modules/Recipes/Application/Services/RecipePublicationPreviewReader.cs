using System.Collections.ObjectModel;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.FoodQuality.ValueObjects;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Nutrition;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Services;

// A proposed edit has no persisted ingredient navigations. Resolve only its direct references
// in the owner's snapshot, including for proposals made before this reader was introduced.
public sealed class RecipePublicationPreviewReader(IProductNutritionReadService products, IRecipeNutritionReadService recipes) {
    internal async Task<RecipeModel> ReadAsync(RecipeModel preview, UserId owner, CancellationToken cancellationToken) {
        var productIds = new HashSet<ProductId>();
        var recipeIds = new HashSet<RecipeId>();
        foreach (RecipeIngredientModel item in preview.Steps.SelectMany(step => step.Ingredients)) {
            if (item.ProductId is { } productId) { productIds.Add(new ProductId(productId)); }
            if (item.NestedRecipeId is { } recipeId) { recipeIds.Add(new RecipeId(recipeId)); }
        }
        if (productIds.Count == 0 && recipeIds.Count == 0) {
            return preview;
        }

        IReadOnlyDictionary<ProductId, ProductNutritionSnapshot> productSources = productIds.Count == 0
            ? ReadOnlyDictionary<ProductId, ProductNutritionSnapshot>.Empty
            : await products.GetAccessibleByIdsAsync(productIds, owner, cancellationToken);
        IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot> recipeSources = recipeIds.Count == 0
            ? ReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot>.Empty
            : await recipes.GetAccessibleByIdsAsync(recipeIds, owner, cancellationToken);
        var nutrition = new List<RecipeNutritionIngredient>();
        ProductNutrient unknown = ProductNutrient.None;
        long missing = 0;
        RecipeIngredientModel Resolve(RecipeIngredientModel item) {
            ProductNutritionSnapshot? product = item.ProductId is { } productId
                ? productSources.GetValueOrDefault(new ProductId(productId)) : null;
            RecipeNutritionSnapshot? nested = item.NestedRecipeId is { } recipeId
                ? recipeSources.GetValueOrDefault(new RecipeId(recipeId)) : null;
            bool canReadProduct = product is not null;
            bool canReadRecipe = nested is not null;
            // Never reinterpret an old quantity against a new unit or serving. Keep the original
            // revision for the next save, and redact even previously stored names after access loss.
            if (product?.MatchesMeasurement(item.ProductMeasurementRevision ?? 0, item.ProductBaseUnit) == false) {
                product = null;
            }
            if (!string.Equals(nested?.ServingRevision, item.NestedRecipeRevision, StringComparison.Ordinal)) {
                nested = null;
            }
            ProductNutrient fields = product?.UnknownNutrients ?? nested?.UnknownNutrients ?? ProductNutrientFields.All;
            unknown |= fields;
            missing += Math.Max(nested?.MissingIngredientCount ?? 0, fields == ProductNutrient.None ? 0 : 1);
            nutrition.Add(RecipeNutritionIngredient.FromStoredSources(item.Amount, product?.BaseAmount,
                product is null ? null : new RecipeNutritionValues(product.CaloriesPerBase, product.ProteinsPerBase,
                    product.FatsPerBase, product.CarbsPerBase, product.FiberPerBase, product.AlcoholPerBase),
                nested?.Servings, nested is null ? null : new RecipeNutritionValues(nested.TotalCalories,
                    nested.TotalProteins, nested.TotalFats, nested.TotalCarbs, nested.TotalFiber, nested.TotalAlcohol)));
            return item with {
                ProductId = canReadProduct ? item.ProductId : null,
                ProductMeasurementRevision = canReadProduct ? item.ProductMeasurementRevision : null,
                ProductName = product?.Name,
                ProductBaseUnit = canReadProduct ? product?.BaseUnit.ToString() ?? item.ProductBaseUnit : null,
                ProductBaseAmount = product?.BaseAmount,
                ProductCaloriesPerBase = product?.CaloriesPerBase,
                ProductProteinsPerBase = product?.ProteinsPerBase,
                ProductFatsPerBase = product?.FatsPerBase,
                ProductCarbsPerBase = product?.CarbsPerBase,
                ProductFiberPerBase = product?.FiberPerBase,
                ProductAlcoholPerBase = product?.AlcoholPerBase,
                NestedRecipeId = canReadRecipe ? item.NestedRecipeId : null,
                NestedRecipeRevision = canReadRecipe ? item.NestedRecipeRevision : null,
                NestedRecipeName = nested?.Name,
                NestedRecipeServings = nested?.Servings,
                NestedRecipeTotalCalories = nested?.TotalCalories,
                NestedRecipeTotalProteins = nested?.TotalProteins,
                NestedRecipeTotalFats = nested?.TotalFats,
                NestedRecipeTotalCarbs = nested?.TotalCarbs,
                NestedRecipeTotalFiber = nested?.TotalFiber,
                NestedRecipeTotalAlcohol = nested?.TotalAlcohol,
                NestedRecipeMissingIngredientCount = nested?.MissingIngredientCount ?? 0,
                UnknownNutrients = ProductNutrientFields.Format(fields),
            };
        }

        RecipeStepModel[] steps = [.. preview.Steps.Select(step => step with {
            Ingredients = step.Ingredients.Select(Resolve).ToArray(),
        })];
        if (!preview.IsNutritionAutoCalculated) {
            return preview with { Steps = steps };
        }

        RecipeNutritionValues totals = RecipeNutritionPolicy.Calculate(nutrition,
            new RecipeNutritionValues(TotalCalories: null, TotalProteins: null, TotalFats: null,
                TotalCarbs: null, TotalFiber: null, TotalAlcohol: null), missing > 0);
        var quality = FoodQualityScore.Calculate(totals.TotalCalories ?? 0, totals.TotalProteins ?? 0,
            totals.TotalFats ?? 0, totals.TotalCarbs ?? 0, totals.TotalFiber ?? 0, totals.TotalAlcohol ?? 0);
        return preview with {
            Steps = steps,
            TotalCalories = totals.TotalCalories,
            TotalProteins = totals.TotalProteins,
            TotalFats = totals.TotalFats,
            TotalCarbs = totals.TotalCarbs,
            TotalFiber = totals.TotalFiber,
            TotalAlcohol = totals.TotalAlcohol,
            QualityScore = quality.Score,
            QualityGrade = quality.Grade.ToString().ToLowerInvariant(),
            MissingIngredientCount = (int)Math.Min(missing, int.MaxValue),
            UnknownNutrients = ProductNutrientFields.Format(unknown),
            ServingRevision = RecipeServingRevision.Create(preview.Id, preview.Servings, totals.TotalCalories,
                totals.TotalProteins, totals.TotalFats, totals.TotalCarbs, totals.TotalFiber, totals.TotalAlcohol,
                unknown, preview.CookedWeightGrams ?? RecipeServingRevision.TotalGrams(
                    steps.SelectMany(step => step.Ingredients).Select(item => (item.Amount, item.ProductBaseUnit)))),
        };
    }
}

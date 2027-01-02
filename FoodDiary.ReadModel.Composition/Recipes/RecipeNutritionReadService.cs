using System.Collections.ObjectModel;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Nutrition;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Recipes;

internal sealed class RecipeNutritionReadService(ICompositionReadContext context) : IRecipeNutritionReadService {
    public Task<IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot>> GetAccessibleByIdsAsync(
        IEnumerable<RecipeId> ids, UserId userId, CancellationToken cancellationToken = default) =>
        ReadAsync(context, ids, userId, cancellationToken);

    internal static async Task<IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot>> ReadAsync(
        ICompositionReadContext context, IEnumerable<RecipeId> ids, UserId userId, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        RecipeId[] recipeIds = [.. ids.Distinct()];
        if (recipeIds.Length == 0) {
            return ReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot>.Empty;
        }

        // Keep the ordered ingredients and the serving basis on one committed version.
        List<RecipeRow> rows = await context.Recipes.AsNoTracking().AsSingleQuery()
            .Where(recipe => Enumerable.Contains(recipeIds, recipe.Id) && (recipe.UserId == userId || recipe.Visibility == Visibility.Public))
            .Select(recipe => new RecipeRow(
                recipe.Id, recipe.Name, recipe.ImageUrl, recipe.Servings, recipe.CookedWeightGrams, recipe.IsNutritionAutoCalculated,
                recipe.PrepTime, recipe.CookTime,
                new RecipeNutritionValues(recipe.TotalCalories, recipe.TotalProteins, recipe.TotalFats,
                    recipe.TotalCarbs, recipe.TotalFiber, recipe.TotalAlcohol),
                new RecipeNutritionValues(recipe.ManualCalories, recipe.ManualProteins, recipe.ManualFats,
                    recipe.ManualCarbs, recipe.ManualFiber, recipe.ManualAlcohol),
                recipe.Steps.OrderBy(step => step.StepNumber).Select(step =>
                    step.Ingredients.OrderBy(item => item.Position).SelectMany(
                        item => context.Products.AsNoTracking().Where(p => p.Id == item.ProductId).DefaultIfEmpty(),
                        (item, product) => new IngredientRow(
                            item.Amount,
                            product != null && (product.UserId == userId || product.Visibility == Visibility.Public)
                                ? product.BaseUnit.ToString() : null,
                            product != null ? product.BaseAmount : null,
                            product == null ? null : new RecipeNutritionValues(product.CaloriesPerBase,
                                product.ProteinsPerBase, product.FatsPerBase, product.CarbsPerBase,
                                product.FiberPerBase, product.AlcoholPerBase),
                            item.NestedRecipe != null ? item.NestedRecipe.Servings : null,
                            item.NestedRecipe == null ? null : new RecipeNutritionValues(
                                item.NestedRecipe.TotalCalories, item.NestedRecipe.TotalProteins, item.NestedRecipe.TotalFats,
                                item.NestedRecipe.TotalCarbs, item.NestedRecipe.TotalFiber, item.NestedRecipe.TotalAlcohol),
                            (product != null ? product.UnknownNutrients : ProductNutrient.None)
                                | (item.NestedRecipe != null ? item.NestedRecipe.UnknownNutrients : ProductNutrient.None)
                                | (item.TextName != null ? ProductNutrientFields.All : ProductNutrient.None),
                            item.NestedRecipe != null ? item.NestedRecipe.MissingIngredientCount : 0))
                        .ToList()).ToList()))
            .ToListAsync(cancellationToken);

        return rows.ToDictionary(row => row.Id, ToSnapshot);
    }

    private static RecipeNutritionSnapshot ToSnapshot(RecipeRow row) {
        IEnumerable<IngredientRow> ingredients = row.Steps.SelectMany(step => step);
        ProductNutrient unknown = row.AutoCalculate
            ? ingredients.Aggregate(ProductNutrient.None, (mask, item) => mask | item.UnknownNutrients)
            : ProductNutrient.None;
        int missing = row.AutoCalculate
            ? (int)Math.Min(int.MaxValue, ingredients.Sum(item => (long)Math.Max(item.NestedMissingCount,
                item.UnknownNutrients == ProductNutrient.None ? 0 : 1)))
            : 0;
        RecipeNutritionValues values = row.AutoCalculate
            ? RecipeNutritionPolicy.Calculate(ingredients.Select(item => RecipeNutritionIngredient.FromStoredSources(
                item.Amount, item.BaseAmount, item.Product, item.Servings, item.Recipe)), row.Stored,
                missing > 0)
            : RecipeNutritionPolicy.SelectManual(row.Manual, row.Stored);

        // Hidden ingredients still contribute to nutrition, but do not reveal a measurable mass.
        double? grams = row.CookedWeightGrams ?? RecipeServingRevision.TotalGrams(ingredients.Select(item => (item.Amount, item.VisibleUnit)));
        string revision = RecipeServingRevision.Create(row.Id.Value, row.Servings, values.TotalCalories,
            values.TotalProteins, values.TotalFats, values.TotalCarbs, values.TotalFiber, values.TotalAlcohol, unknown, grams);
        return new RecipeNutritionSnapshot(row.Id, row.Name, row.ImageUrl, row.Servings, values.TotalCalories,
            values.TotalProteins, values.TotalFats, values.TotalCarbs, values.TotalFiber, values.TotalAlcohol, unknown, revision) {
            TotalGrams = grams,
            CookedWeightGrams = row.CookedWeightGrams,
            PrepTime = row.PrepTime,
            CookTime = row.CookTime,
            IngredientCount = row.Steps.Sum(step => step.Count),
            MissingIngredientCount = missing,
        };
    }

    private sealed record RecipeRow(
        RecipeId Id, string Name, string? ImageUrl, int Servings, double? CookedWeightGrams, bool AutoCalculate,
        int? PrepTime, int? CookTime,
        RecipeNutritionValues Stored, RecipeNutritionValues Manual, List<List<IngredientRow>> Steps);

    private sealed record IngredientRow(
        double Amount, string? VisibleUnit, double? BaseAmount, RecipeNutritionValues? Product,
        int? Servings, RecipeNutritionValues? Recipe, ProductNutrient UnknownNutrients, int NestedMissingCount);
}

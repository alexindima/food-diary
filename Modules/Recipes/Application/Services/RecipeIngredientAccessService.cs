using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Results;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Services;

public static class RecipeIngredientAccessService {
    // The stored proposal may contain references absent from both the live recipe and the new
    // submission. Check visibility only here. Serving and unit changes can be corrected in the edit.
    internal static async Task<bool> CanReadOriginalAsync(
        IReadOnlyList<RecipeStepInput> steps,
        UserId userId,
        IProductMeasurementReadService products,
        IRecipeLookupService recipes,
        CancellationToken cancellationToken) {
        Result<IReadOnlyList<ProductId>> productIds = ParseProductIds(steps);
        Result<IReadOnlyList<RecipeId>> recipeIds = ParseNestedRecipeIds(steps);
        if (productIds.IsFailure || recipeIds.IsFailure) {
            return false;
        }
        if (productIds.Value.Count > 0) {
            IReadOnlyDictionary<ProductId, ProductMeasurementSnapshot> accessible =
                await products.GetAccessibleByIdsAsync(productIds.Value, userId, cancellationToken);
            if (!productIds.Value.All(accessible.ContainsKey)) {
                return false;
            }
        }
        if (recipeIds.Value.Count > 0) {
            IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem> accessible =
                await recipes.GetAccessibleByIdsAsync(recipeIds.Value, userId, cancellationToken);
            if (!recipeIds.Value.All(accessible.ContainsKey)) {
                return false;
            }
        }
        return true;
    }

    public static async Task<Result> EnsureIngredientsAccessibleAsync(
        IReadOnlyList<RecipeStepInput> steps,
        RecipeId? recipeId,
        UserId userId,
        IProductMeasurementReadService productLookupService,
        IRecipeLookupService recipeLookupService,
        CancellationToken cancellationToken) {
        Result<IReadOnlyList<ProductId>> productIdsResult = ParseProductIds(steps);
        if (productIdsResult.IsFailure) {
            return Result.Failure(productIdsResult.Error);
        }

        IReadOnlyList<ProductId> productIds = productIdsResult.Value;

        if (productIds.Count > 0) {
            IReadOnlyDictionary<ProductId, ProductMeasurementSnapshot> products = await productLookupService.GetAccessibleByIdsAsync(productIds, userId, cancellationToken);
            if (products.Count != productIds.Count) {
                return Result.Failure(Errors.Validation.Invalid(
                    nameof(RecipeIngredientInput.ProductId),
                    "Product not found or you do not have access to it."));
            }
            foreach (RecipeIngredientInput ingredient in steps.SelectMany(step => step.Ingredients)) {
                if (ingredient.ProductId is { } id &&
                    !products[new ProductId(id)].MatchesMeasurement(ingredient.ExpectedProductRevision, ingredient.ExpectedProductUnit)) {
                    return Result.Failure(ProductErrors.MeasurementConflict);
                }
            }
        }

        Result<IReadOnlyList<RecipeId>> nestedRecipeIdsResult = ParseNestedRecipeIds(steps);
        if (nestedRecipeIdsResult.IsFailure) {
            return Result.Failure(nestedRecipeIdsResult.Error);
        }

        IReadOnlyList<RecipeId> nestedRecipeIds = nestedRecipeIdsResult.Value;

        if (recipeId.HasValue && nestedRecipeIds.Contains(recipeId.Value)) {
            return Result.Failure(Errors.Validation.Invalid(
                nameof(RecipeIngredientInput.NestedRecipeId),
                "Recipe cannot contain itself as an ingredient."));
        }

        if (nestedRecipeIds.Count == 0) {
            return Result.Success();
        }

        IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem> recipes = await recipeLookupService.GetAccessibleByIdsAsync(nestedRecipeIds, userId, cancellationToken);
        if (recipes.Count != nestedRecipeIds.Count) {
            return Result.Failure(Errors.Validation.Invalid(
                nameof(RecipeIngredientInput.NestedRecipeId),
                "Nested recipe not found or you do not have access to it."));
        }

        foreach (RecipeIngredientInput ingredient in steps.SelectMany(step => step.Ingredients)) {
            if (ingredient.NestedRecipeId is { } id && !string.Equals(ingredient.ExpectedRecipeRevision,
                recipes[new RecipeId(id)].ServingRevision, StringComparison.Ordinal)) {
                return Result.Failure(RecipeErrors.ServingConflict);
            }
        }

        return recipeId.HasValue
            ? await EnsureNoIndirectCycleAsync(recipeId.Value, recipes.Values, userId, recipeLookupService, cancellationToken)
            : Result.Success();
    }

    private static async Task<Result> EnsureNoIndirectCycleAsync(
        RecipeId recipeId,
        IEnumerable<RecipeOverviewReadItem> initialRecipes,
        UserId userId,
        IRecipeLookupService recipeLookupService,
        CancellationToken cancellationToken) {
        var visited = new HashSet<RecipeId>();
        IReadOnlyCollection<RecipeOverviewReadItem> currentRecipes = [.. initialRecipes];

        // Invariant: currentRecipes is non-empty on entry (the caller only invokes this
        // method with a non-empty nested-recipe set) and is re-established at the bottom
        // of every iteration that doesn't return early, so the loop never falls out
        // through a false condition check; while (true) makes that explicit.
        while (true) {
            var nextIds = new HashSet<RecipeId>();
            foreach (RecipeOverviewReadItem recipe in currentRecipes) {
                if (!visited.Add(recipe.Id)) {
                    continue;
                }

                foreach (Guid nestedIdValue in recipe.Steps
                    .SelectMany(step => step.Ingredients)
                    .Where(ingredient => ingredient.NestedRecipeId.HasValue)
                    .Select(ingredient => ingredient.NestedRecipeId!.Value)) {
                    var nestedId = new RecipeId(nestedIdValue);
                    if (nestedId == recipeId) {
                        return Result.Failure(Errors.Validation.Invalid(
                            nameof(RecipeIngredientInput.NestedRecipeId),
                            "Nested recipes would create a circular dependency."));
                    }

                    if (!visited.Contains(nestedId)) {
                        nextIds.Add(nestedId);
                    }
                }
            }

            if (nextIds.Count == 0) {
                return Result.Success();
            }

            IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem> nextRecipes = await recipeLookupService
                .GetAccessibleByIdsAsync(nextIds, userId, cancellationToken);
            if (nextRecipes.Count != nextIds.Count) {
                return Result.Failure(Errors.Validation.Invalid(
                    nameof(RecipeIngredientInput.NestedRecipeId),
                    "Nested recipe dependency not found or you do not have access to it."));
            }

            currentRecipes = [.. nextRecipes.Values];
        }
    }

    private static Result<IReadOnlyList<ProductId>> ParseProductIds(IReadOnlyList<RecipeStepInput> steps) =>
        ParseIngredientIds(
            steps,
            ingredient => ingredient.ProductId,
            nameof(RecipeIngredientInput.ProductId),
            "Product id",
            value => new ProductId(value));

    private static Result<IReadOnlyList<RecipeId>> ParseNestedRecipeIds(IReadOnlyList<RecipeStepInput> steps) =>
        ParseIngredientIds(
            steps,
            ingredient => ingredient.NestedRecipeId,
            nameof(RecipeIngredientInput.NestedRecipeId),
            "Nested recipe id",
            value => new RecipeId(value));

    private static Result<IReadOnlyList<TId>> ParseIngredientIds<TId>(
        IReadOnlyList<RecipeStepInput> steps,
        Func<RecipeIngredientInput, Guid?> getId,
        string fieldName,
        string displayName,
        Func<Guid, TId> createId) where TId : struct {
        var ids = new HashSet<TId>();
        foreach (RecipeIngredientInput ingredient in steps.SelectMany(step => step.Ingredients)) {
            Result<TId?> idResult = RecipeOptionalEntityIdParser.Parse(getId(ingredient), fieldName, displayName, createId);
            if (idResult.IsFailure) {
                return Result.Failure<IReadOnlyList<TId>>(idResult.Error);
            }

            if (idResult.Value.HasValue) {
                ids.Add(idResult.Value.Value);
            }
        }

        return Result.Success<IReadOnlyList<TId>>(ids.ToList());
    }
}

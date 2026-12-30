using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Recipes.Application.Queries.ExportCatalogRecipes;

public sealed class ExportCatalogRecipesQueryHandler(IRecipeOverviewReadService reader, IReadSnapshotExecutor snapshots)
    : IQueryHandler<ExportCatalogRecipesQuery, Result<IReadOnlyList<CatalogRecipeModel>>> {
    private const int PageSize = 100;
    private const int MaximumRecipes = 5000;
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(60), MaximumQueries: MaximumRecipes / PageSize * 8);

    public async Task<Result<IReadOnlyList<CatalogRecipeModel>>> Handle(ExportCatalogRecipesQuery query, CancellationToken cancellationToken) {
        IReadOnlyList<RecipeOverviewReadItem>? recipes = await snapshots.ExecuteAsync(SnapshotBudget, ReadAsync, cancellationToken);
        if (recipes is null) {
            return Result.Failure<IReadOnlyList<CatalogRecipeModel>>(
                Errors.Validation.Invalid("Catalog", $"Export supports at most {MaximumRecipes} recipes."));
        }
        return Result.Success<IReadOnlyList<CatalogRecipeModel>>(recipes.Select(ToCatalogModel).ToArray());
    }

    private async Task<IReadOnlyList<RecipeOverviewReadItem>?> ReadAsync(CancellationToken cancellationToken) {
        var result = new List<RecipeOverviewReadItem>();
        for (int page = 1; ; page++) {
            (IReadOnlyList<RecipeOverviewReadItem> items, int total) = await reader.GetPagedAsync(
                UserId.Empty, includePublic: true, page, PageSize, new RecipeQueryFilters(Search: null), cancellationToken);
            if (total > MaximumRecipes) {
                return null;
            }
            result.AddRange(items);
            if (result.Count >= total || items.Count == 0) {
                return result;
            }
        }
    }

    private static CatalogRecipeModel ToCatalogModel(RecipeOverviewReadItem item) =>
        new(item.Id.Value, item.Name, item.Description, item.Category, item.ImageUrl, item.PrepTime,
            item.CookTime, item.Servings, item.Language, item.LanguageConfirmed, item.IsNutritionAutoCalculated,
            item.ManualCalories, item.ManualProteins, item.ManualFats, item.ManualCarbs, item.ManualFiber, item.ManualAlcohol,
            item.Steps.Select(step => new RecipeStepInput(step.StepNumber, step.Instruction, step.Title, step.ImageUrl, ImageAssetId: null,
                step.Ingredients.Select(ingredient => new RecipeIngredientInput(ingredient.ProductId, ingredient.NestedRecipeId, ingredient.Amount) {
                    ExpectedRecipeRevision = ingredient.NestedRecipeRevision,
                    ExpectedProductRevision = ingredient.ProductMeasurementRevision ?? 0,
                    ExpectedProductUnit = ingredient.ProductBaseUnit,
                    TextName = ingredient.TextName,
                    AmountText = ingredient.AmountText,
                }).ToArray())).ToArray()) { CookedWeightGrams = item.CookedWeightGrams };
}

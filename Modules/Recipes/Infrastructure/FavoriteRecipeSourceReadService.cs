using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Common;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Models;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Recipes.Infrastructure;

internal sealed class FavoriteRecipeSourceReadService(IRecipeNutritionReadService source) : IFavoriteRecipeSourceReadService {
    public async Task<Result<FavoriteRecipeSourceModel>> GetAccessibleAsync(RecipeId id, UserId userId, CancellationToken cancellationToken = default) {
        IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot> recipes = await source.GetAccessibleByIdsAsync(
            [id], userId, cancellationToken);
        RecipeNutritionSnapshot? item = recipes.GetValueOrDefault(id);
        return item is null
            ? Result.Failure<FavoriteRecipeSourceModel>(RecipeErrors.NotFound(id.Value))
            : Result.Success(new FavoriteRecipeSourceModel(
                item.Name, item.ImageUrl, item.TotalCalories, ManualCalories: null,
                item.Servings, item.PrepTime, item.CookTime, item.IngredientCount) {
                TotalProteins = item.TotalProteins ?? 0,
                TotalFats = item.TotalFats ?? 0,
                TotalCarbs = item.TotalCarbs ?? 0,
                TotalFiber = item.TotalFiber ?? 0,
                TotalAlcohol = item.TotalAlcohol ?? 0,
                UnknownNutrients = item.UnavailableFields,
                ServingRevision = item.ServingRevision,
                CookedWeightGrams = item.CookedWeightGrams,
            });
    }
}

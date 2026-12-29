using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Models;
using FoodDiary.Application.Contracts.Common.Models;

namespace FoodDiary.Modules.Recipes.Application.Models;

public sealed record RecipeOverviewModel(
    IReadOnlyList<RecipeModel> RecentItems,
    PagedResponse<RecipeModel> AllRecipes,
    IReadOnlyList<FavoriteRecipeModel> FavoriteItems,
    int FavoriteTotalCount,
    int MineTotalCount = 0);

using FoodDiary.Modules.Recipes.Application.Queries.GetPublicRecipe;
using FoodDiary.Modules.Recipes.Application.Queries.GetPublicRecipeCategories;
using FoodDiary.Modules.Recipes.Application.Queries.GetPublicRecipes;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Presentation.Requests;

namespace FoodDiary.Modules.Recipes.Presentation.Mappings;

public static class PublicRecipeHttpQueryMappings {
    public static GetPublicRecipesQuery ToQuery(this PublicRecipesHttpQuery query, Guid? viewerId) =>
        new(query.Page, query.Limit, query.Search, query.Category, query.MaxTotalTime, query.SortBy, query.Language, ViewerId: viewerId);

    public static GetPublicRecipesQuery ToQuery(this PublicRecipeSearchHttpRequest request, Guid? viewerId) =>
        new(request.Page, request.Limit, request.Search, string.IsNullOrWhiteSpace(request.Category) ? null : request.Category,
            request.MaxTotalTime, request.SortBy, request.Language,
            new RecipeServingFilters(request.MaxCaloriesPerServing, request.MinProteinPerServing, request.RemainingCalories,
                request.RemainingProtein, request.RemainingFat, request.RemainingCarbs,
                SmartPortions: request.SmartPortions, Snack: request.Snack, SnackCalories: request.SnackCalories), request.FavoritesOnly, viewerId);

    public static GetPublicRecipeCategoriesQuery ToPublicCategoriesQuery(this string? search, string? language) =>
        new(search, language);

    public static GetPublicRecipeQuery ToPublicRecipeQuery(this Guid id, Guid? viewerId) => new(id, viewerId);
}

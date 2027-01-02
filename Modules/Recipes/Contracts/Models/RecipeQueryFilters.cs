using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Contracts.Models;

public sealed record RecipeQueryFilters(
    string? Search,
    string? Category = null,
    int? MaxTotalTime = null,
    double? CaloriesFrom = null,
    double? CaloriesTo = null,
    bool? HasImage = null,
    string SortBy = "newest", string? Language = null,
    RecipeServingFilters? Serving = null,
    UserId? FavoriteOwnerId = null,
    IReadOnlyList<RecipeId>? RecentIds = null,
    bool SearchIngredients = false,
    bool Picker = false,
    RecipeId? ExcludedRecipeId = null);

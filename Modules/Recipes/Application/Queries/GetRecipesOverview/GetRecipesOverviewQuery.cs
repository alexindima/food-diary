using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Recipes.Application.Models;

namespace FoodDiary.Modules.Recipes.Application.Queries.GetRecipesOverview;

public sealed record GetRecipesOverviewQuery(
    Guid? UserId,
    int Page,
    int Limit,
    string? Search,
    bool IncludePublic,
    int RecentLimit = 10,
    int FavoriteLimit = 10,
    string? Category = null,
    int? MaxTotalTime = null,
    double? CaloriesFrom = null,
    double? CaloriesTo = null,
    bool? HasImage = null,
    string? Scope = null,
    string SortBy = "newest",
    bool Picker = false,
    Guid? ExcludedRecipeId = null)
    : IQuery<Result<RecipeOverviewModel>>, IUserRequest;

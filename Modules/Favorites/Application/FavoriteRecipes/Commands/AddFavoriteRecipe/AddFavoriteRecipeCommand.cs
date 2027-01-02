using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Models;

namespace FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Commands.AddFavoriteRecipe;

public record AddFavoriteRecipeCommand(
    Guid? UserId,
    Guid RecipeId,
    string? Name,
    double? PreferredServings = null,
    string? ExpectedServingRevision = null) : ICommand<Result<FavoriteRecipeModel>>, IUserRequest;

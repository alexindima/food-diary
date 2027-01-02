using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Commands.UpdateFavoriteRecipe;

public sealed record UpdateFavoriteRecipeCommand(
    Guid? UserId, Guid FavoriteRecipeId, double? PreferredServings, string? ExpectedServingRevision)
    : ICommand<Result<FavoriteRecipeModel>>, IUserRequest;

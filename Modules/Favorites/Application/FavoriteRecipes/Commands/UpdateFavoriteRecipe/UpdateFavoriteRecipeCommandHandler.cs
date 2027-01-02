using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteRecipes.Common;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Mappings;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Common;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Models;
using FoodDiary.Modules.Favorites.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteRecipes;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Commands.UpdateFavoriteRecipe;

public sealed class UpdateFavoriteRecipeCommandHandler(
    IFavoriteRecipeWriteRepository favorites, IFavoriteRecipeSourceReadService sources, ICurrentUserAccessService access)
    : ICommandHandler<UpdateFavoriteRecipeCommand, Result<FavoriteRecipeModel>> {
    public async Task<Result<FavoriteRecipeModel>> Handle(UpdateFavoriteRecipeCommand command, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(command.UserId, access, cancellationToken);
        if (owner.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<FavoriteRecipeModel>(owner);
        }
        Result<FavoriteRecipeId> favoriteId = RequiredIdParser.Parse(
            command.FavoriteRecipeId, nameof(command.FavoriteRecipeId),
            "Favorite recipe id must not be empty.", value => new FavoriteRecipeId(value));
        if (favoriteId.IsFailure) {
            return RequiredIdParser.ToFailure<FavoriteRecipeModel, FavoriteRecipeId>(favoriteId);
        }
        FavoriteRecipe? favorite = await favorites.GetOwnedByIdAsync(
            favoriteId.Value, owner.Value, asTracking: true, cancellationToken);
        if (favorite is null) {
            return Result.Failure<FavoriteRecipeModel>(FavoriteRecipeErrors.NotFound(command.FavoriteRecipeId));
        }

        Result<FavoriteRecipeSourceModel> source = await sources.GetAccessibleAsync(favorite.RecipeId, owner.Value, cancellationToken);
        if (source.IsFailure) {
            return Result.Failure<FavoriteRecipeModel>(FavoriteRecipeErrors.NotFound(command.FavoriteRecipeId));
        }
        Error? error = FavoriteRecipePortion.Apply(favorite, command.PreferredServings,
            command.ExpectedServingRevision, source.Value.ServingRevision);
        return error is null
            ? Result.Success(favorite.ToModel(source.Value))
            : Result.Failure<FavoriteRecipeModel>(error);
    }
}

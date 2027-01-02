using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteRecipes.Common;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Mappings;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Models;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteRecipes;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Commands.AddFavoriteRecipe;

public sealed class AddFavoriteRecipeCommandHandler(
    IFavoriteRecipeWriteRepository favoriteRecipeRepository,
    IFavoriteRecipeSourceReadService sourceReadService,
    ICurrentUserAccessService currentUserAccessService)
    : ICommandHandler<AddFavoriteRecipeCommand, Result<FavoriteRecipeModel>> {
    public async Task<Result<FavoriteRecipeModel>> Handle(
        AddFavoriteRecipeCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver
            .ResolveAsync(command.UserId, currentUserAccessService, cancellationToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure<FavoriteRecipeModel>(userIdResult);
        }

        Result<RecipeId> recipeIdResult = RequiredIdParser.Parse(
            command.RecipeId,
            nameof(command.RecipeId),
            "Recipe id must not be empty.",
            value => new RecipeId(value));
        if (recipeIdResult.IsFailure) {
            return RequiredIdParser.ToFailure<FavoriteRecipeModel, RecipeId>(recipeIdResult);
        }

        UserId userId = userIdResult.Value;
        RecipeId recipeId = recipeIdResult.Value;
        Result<FavoriteRecipeSourceModel> sourceResult = await sourceReadService
            .GetAccessibleAsync(recipeId, userId, cancellationToken);
        if (sourceResult.IsFailure) {
            return Result.Failure<FavoriteRecipeModel>(sourceResult.Error);
        }

        FavoriteRecipeSourceModel recipe = sourceResult.Value;

        FavoriteRecipe? existing = await favoriteRecipeRepository.GetByRecipeIdAsync(recipeId, userId, cancellationToken);
        if (existing is not null) {
            return Result.Failure<FavoriteRecipeModel>(FavoriteRecipeErrors.AlreadyExists);
        }

        var favorite = FavoriteRecipe.Create(userId, recipeId, command.Name);
        if (command.PreferredServings.HasValue && FavoriteRecipePortion.Apply(favorite, command.PreferredServings,
            command.ExpectedServingRevision, recipe.ServingRevision) is { } error) {
            return Result.Failure<FavoriteRecipeModel>(error);
        }
        await favoriteRecipeRepository.AddAsync(favorite, cancellationToken);

        return Result.Success(favorite.ToModel(recipe));
    }
}

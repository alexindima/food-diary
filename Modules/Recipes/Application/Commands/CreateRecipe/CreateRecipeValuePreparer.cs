using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Domain.Primitives;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Results;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Commands.CreateRecipe;

internal static class CreateRecipeValuePreparer {
    public static async Task<Result<CreateRecipeValues>> PrepareAsync(
        CreateRecipeCommand command,
        ICurrentUserAccessService currentUserAccessService,
        IImageAssetAccessService imageAssetAccessService,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure<CreateRecipeValues>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        IImageAssetAccessService images = await RecipeImageAssetResolver.PrepareAsync(
            imageAssetAccessService, userId, command.ImageAssetId, command.ImageAssetIds, command.Steps, cancellationToken);
        Result<ImageAssetResolution> imageAssetResult = await ImageAssetResolver.ResolveOptionalAsync(
            command.ImageAssetId,
            nameof(command.ImageAssetId),
            userId,
            images,
            cancellationToken);
        if (imageAssetResult.IsFailure) {
            return Result.Failure<CreateRecipeValues>(imageAssetResult.Error);
        }

        Result<Visibility> visibilityResult = SharedEnumValueParser.ParseRequired<Visibility>(
            command.Visibility,
            nameof(command.Visibility),
            "Unknown visibility value.");
        if (visibilityResult.IsFailure) {
            return Result.Failure<CreateRecipeValues>(visibilityResult.Error);
        }

        return Result.Success(new CreateRecipeValues(
            userId,
            visibilityResult.Value,
            images,
            imageAssetResult.Value.ImageAssetId,
            imageAssetResult.Value.ImageAsset));
    }
}

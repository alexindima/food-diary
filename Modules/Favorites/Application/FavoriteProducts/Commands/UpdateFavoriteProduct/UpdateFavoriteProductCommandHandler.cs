using FoodDiary.Modules.Favorites.Domain.ValueObjects;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Favorites.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteProducts.Common;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Mappings;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Models;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteProducts;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Favorites.Application.FavoriteProducts.Commands.UpdateFavoriteProduct;

public sealed class UpdateFavoriteProductCommandHandler(
    IFavoriteProductWriteRepository favoriteProductRepository,
    ICurrentUserAccessService currentUserAccessService,
    IFavoriteProductSourceReadService sourceReadService)
    : ICommandHandler<UpdateFavoriteProductCommand, Result<FavoriteProductModel>> {
    public async Task<Result<FavoriteProductModel>> Handle(
        UpdateFavoriteProductCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver
            .ResolveAsync(command.UserId, currentUserAccessService, cancellationToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure<FavoriteProductModel>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        Result<FavoriteProductId> favoriteProductIdResult = RequiredIdParser.Parse(
            command.FavoriteProductId,
            nameof(command.FavoriteProductId),
            "Favorite product id must not be empty.",
            value => new FavoriteProductId(value));
        if (favoriteProductIdResult.IsFailure) {
            return RequiredIdParser.ToFailure<FavoriteProductModel, FavoriteProductId>(favoriteProductIdResult);
        }

        FavoriteProductId favoriteProductId = favoriteProductIdResult.Value;
        FavoriteProduct? favorite = await favoriteProductRepository.GetByIdAsync(
            favoriteProductId,
            userId,
            asTracking: true,
            cancellationToken: cancellationToken);

        if (favorite is null) {
            return Result.Failure<FavoriteProductModel>(FavoriteProductErrors.NotFound(command.FavoriteProductId));
        }

        Result<FavoriteProductSourceModel> sourceResult = await sourceReadService
            .GetAccessibleAsync(favorite.ProductId, userId, command.ExpectedMeasurementRevision, cancellationToken);
        if (sourceResult.IsFailure) {
            return Result.Failure<FavoriteProductModel>(sourceResult.Error.Kind == ErrorKind.Conflict
                ? sourceResult.Error
                : FavoriteProductErrors.NotFound(command.FavoriteProductId));
        }

        if (!command.PreserveName) {
            favorite.UpdateName(command.Name);
        }
        favorite.UpdatePreferredQuantity(
            command.PreferredPortionAmount is { } amount ? PreferredProductQuantity.FromAmount(amount) : null,
            sourceResult.Value.MeasurementRevision);

        await favoriteProductRepository.UpdateAsync(favorite, cancellationToken);
        return Result.Success(favorite.ToModel(sourceResult.Value));
    }
}

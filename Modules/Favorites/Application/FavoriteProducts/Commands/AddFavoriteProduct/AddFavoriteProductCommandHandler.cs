using FoodDiary.Modules.Favorites.Domain.ValueObjects;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteProducts.Common;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Mappings;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Models;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteProducts;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Favorites.Application.FavoriteProducts.Commands.AddFavoriteProduct;

public sealed class AddFavoriteProductCommandHandler(
    IFavoriteProductWriteRepository favoriteProductRepository,
    IFavoriteProductSourceReadService sourceReadService,
    ICurrentUserAccessService currentUserAccessService)
    : ICommandHandler<AddFavoriteProductCommand, Result<FavoriteProductModel>> {
    public async Task<Result<FavoriteProductModel>> Handle(
        AddFavoriteProductCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver
            .ResolveAsync(command.UserId, currentUserAccessService, cancellationToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure<FavoriteProductModel>(userIdResult);
        }

        Result<ProductId> productIdResult = RequiredIdParser.Parse(
            command.ProductId,
            nameof(command.ProductId),
            "Product id must not be empty.",
            value => new ProductId(value));
        if (productIdResult.IsFailure) {
            return RequiredIdParser.ToFailure<FavoriteProductModel, ProductId>(productIdResult);
        }

        UserId userId = userIdResult.Value;
        ProductId productId = productIdResult.Value;
        Result<FavoriteProductSourceModel> sourceResult = await sourceReadService
            .GetAccessibleAsync(productId, userId, command.ExpectedMeasurementRevision, cancellationToken);
        if (sourceResult.IsFailure) {
            return Result.Failure<FavoriteProductModel>(sourceResult.Error);
        }

        FavoriteProductSourceModel product = sourceResult.Value;

        FavoriteProduct? existing = await favoriteProductRepository.GetByProductIdAsync(productId, userId, cancellationToken);
        if (existing is not null) {
            return Result.Failure<FavoriteProductModel>(FavoriteProductErrors.AlreadyExists);
        }

        var favorite = FavoriteProduct.CreateWithPreferredQuantity(
            userId, productId, command.Name,
            PreferredProductQuantity.FromAmount(command.PreferredPortionAmount ?? product.DefaultPortionAmount),
            product.MeasurementRevision);
        await favoriteProductRepository.AddAsync(favorite, cancellationToken);

        return Result.Success(favorite.ToModel(product));
    }
}

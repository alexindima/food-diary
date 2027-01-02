using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Models;

namespace FoodDiary.Modules.Favorites.Application.FavoriteProducts.Commands.UpdateFavoriteProduct;

public record UpdateFavoriteProductCommand(
    Guid? UserId,
    Guid FavoriteProductId,
    string? Name,
    double? PreferredPortionAmount,
    int? ExpectedMeasurementRevision = null,
    bool PreserveName = false) : ICommand<Result<FavoriteProductModel>>, IUserRequest;

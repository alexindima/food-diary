using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Queries.GetFavoriteProductPage;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Commands.AddFavoriteProduct;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Commands.RemoveFavoriteProduct;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Commands.UpdateFavoriteProduct;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Queries.GetFavoriteProducts;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Queries.IsProductFavorite;
using FoodDiary.Modules.Favorites.Presentation.Features.FavoriteProducts.Requests;

namespace FoodDiary.Modules.Favorites.Presentation.Features.FavoriteProducts.Mappings;

public static class FavoriteProductHttpMappings {
    extension(GetFavoriteProductPageHttpQuery query) {
        public GetFavoriteProductPageQuery ToQuery(Guid userId) => new(userId, query.Page, query.Limit, query.Search);
    }

    extension(AddFavoriteProductHttpRequest request) {
        public AddFavoriteProductCommand ToCommand(Guid userId) =>
                new(userId, request.ProductId, request.Name, request.PreferredPortionAmount, request.ExpectedMeasurementRevision);
    }

    extension(UpdateFavoriteProductHttpRequest request) {
        public UpdateFavoriteProductCommand ToCommand(Guid userId, Guid favoriteProductId) =>
            new(userId, favoriteProductId, request.Name, request.ResetPreferredPortion ? null : request.PreferredPortionAmount,
                request.ExpectedMeasurementRevision, request.PreserveName);
    }

    extension(Guid id) {
        public RemoveFavoriteProductCommand ToDeleteCommand(Guid userId) =>
            new(userId, id);
        public GetFavoriteProductsQuery ToQuery() =>
            new(id);
        public IsProductFavoriteQuery ToIsFavoriteQuery(Guid userId) =>
            new(userId, id);
    }
}

using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Commands.RestoreFavoriteMeal;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.GetFavoriteMealPage;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.LookupFavoriteMeals;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Commands.AddFavoriteMeal;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Commands.RemoveFavoriteMeal;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Models;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.GetFavoriteMeals;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.IsMealFavorite;
using FoodDiary.Modules.Favorites.Presentation.Features.FavoriteMeals.Requests;
using FoodDiary.Modules.Favorites.Presentation.Contracts.Features.FavoriteMeals.Responses;

namespace FoodDiary.Modules.Favorites.Presentation.Features.FavoriteMeals.Mappings;

public static class FavoriteMealHttpMappings {
    extension(Guid[] mealIds) {
        public LookupFavoriteMealsQuery ToLookupQuery(Guid userId) => new(userId, mealIds);
    }

    extension(IReadOnlyDictionary<Guid, Guid> favorites) {
        public FavoriteMealLookupHttpResponse[] ToHttpResponse() =>
            [.. favorites.Select(entry => new FavoriteMealLookupHttpResponse(entry.Key, entry.Value))];
    }

    extension(AddFavoriteMealHttpRequest request) {
        public AddFavoriteMealCommand ToCommand(Guid userId) =>
                new(userId, request.MealId, request.Name);
    }

    extension(GetFavoriteMealPageHttpQuery query) {
        public GetFavoriteMealPageQuery ToQuery(Guid userId) =>
            new(userId, query.Page, query.Limit, query.Search);
    }

    extension(Guid id) {
        public RestoreFavoriteMealCommand ToRestoreCommand(Guid userId) =>
            new(userId, id);
        public RemoveFavoriteMealCommand ToDeleteCommand(Guid userId) =>
            new(userId, id);
        public GetFavoriteMealsQuery ToQuery() =>
            new(id);
        public IsMealFavoriteQuery ToIsFavoriteQuery(Guid userId) =>
            new(userId, id);
    }

    extension(FavoriteMealModel model) {
        public FavoriteMealHttpResponse ToHttpResponse() =>
                new(
                    model.Id,
                    model.MealId,
                    model.Name,
                    model.CreatedAtUtc,
                    model.MealDate,
                    model.MealType,
                    model.TotalCalories,
                    model.TotalProteins,
                    model.TotalFats,
                    model.TotalCarbs,
                    model.ItemCount) {
                    MealRevision = model.MealRevision,
                    ItemImageUrls = model.ItemImageUrls,
                    ImageUrl = model.ImageUrl,
                    TotalFiber = model.TotalFiber,
                    UnknownNutrients = model.UnknownNutrients,
                    ItemNames = model.ItemNames,
                };
    }
}

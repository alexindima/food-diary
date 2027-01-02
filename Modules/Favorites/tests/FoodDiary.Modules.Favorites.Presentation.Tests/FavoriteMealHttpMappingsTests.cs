using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Commands.RestoreFavoriteMeal;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.GetFavoriteMealPage;
using FoodDiary.Modules.Favorites.Presentation.Features.FavoriteMeals.Mappings;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Commands.AddFavoriteMeal;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Commands.RemoveFavoriteMeal;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Models;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.GetFavoriteMeals;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.IsMealFavorite;
using FoodDiary.Modules.Favorites.Presentation.Features.FavoriteMeals.Requests;
using FoodDiary.Modules.Favorites.Presentation.Contracts.Features.FavoriteMeals.Responses;

namespace FoodDiary.Modules.Favorites.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class FavoriteMealHttpMappingsTests {
    [Fact]
    public void ToRestoreCommand_MapsOwnerAndFavoriteId() {
        var userId = Guid.NewGuid();
        var favoriteId = Guid.NewGuid();
        RestoreFavoriteMealCommand command = favoriteId.ToRestoreCommand(userId);
        Assert.Multiple(
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal(favoriteId, command.FavoriteMealId));
    }

    [Fact]
    public void PageQuery_ToQuery_PreservesOwnerPagingAndSearch() {
        var userId = Guid.NewGuid();
        var request = new GetFavoriteMealPageHttpQuery { Page = 2, Limit = 10, Search = " rice " };
        GetFavoriteMealPageQuery query = request.ToQuery(userId);
        Assert.Multiple(
            () => Assert.Equal(userId, query.UserId),
            () => Assert.Equal(request.Page, query.Page),
            () => Assert.Equal(request.Limit, query.Limit),
            () => Assert.Equal(request.Search, query.Search));
    }

    [Fact]
    public void AddFavoriteMealRequest_ToCommand_MapsAllFields() {
        var userId = Guid.NewGuid();
        var mealId = Guid.NewGuid();
        var request = new AddFavoriteMealHttpRequest(mealId, "My favorite breakfast");

        AddFavoriteMealCommand command = request.ToCommand(userId);

        Assert.Multiple(
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal(mealId, command.MealId),
            () => Assert.Equal("My favorite breakfast", command.Name));
    }

    [Fact]
    public void ToDeleteCommand_MapsUserIdAndFavoriteId() {
        var userId = Guid.NewGuid();
        var favoriteId = Guid.NewGuid();

        RemoveFavoriteMealCommand command = favoriteId.ToDeleteCommand(userId);

        Assert.Equal(userId, command.UserId);
        Assert.Equal(favoriteId, command.FavoriteMealId);
    }

    [Fact]
    public void ToQuery_MapsUserId() {
        var userId = Guid.NewGuid();

        GetFavoriteMealsQuery query = userId.ToQuery();

        Assert.Equal(userId, query.UserId);
    }

    [Fact]
    public void ToIsFavoriteQuery_MapsUserIdAndMealId() {
        var userId = Guid.NewGuid();
        var mealId = Guid.NewGuid();

        IsMealFavoriteQuery query = mealId.ToIsFavoriteQuery(userId);

        Assert.Equal(userId, query.UserId);
        Assert.Equal(mealId, query.MealId);
    }

    [Fact]
    public void FavoriteMealModel_ToHttpResponse_MapsAllFields() {
        var id = Guid.NewGuid();
        var mealId = Guid.NewGuid();
        DateTime createdAt = DateTime.UtcNow;
        DateTime mealDate = DateTime.UtcNow.Date;
        var model = new FavoriteMealModel(id, mealId, "Breakfast", createdAt, mealDate, "Breakfast", 450, 30, 15, 55, 3) {
            MealRevision = "source-revision",
            ItemImageUrls = ["https://example.com/rice.jpg"],
            ImageUrl = "https://example.com/meal.jpg",
            TotalFiber = 7.5,
            UnknownNutrients = ["fiberPerBase"],
            ItemNames = ["Rice"],
        };

        FavoriteMealHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(new[] { "https://example.com/rice.jpg" }, response.ItemImageUrls),
            () => Assert.Equal("https://example.com/meal.jpg", response.ImageUrl),
            () => Assert.Equal(7.5, response.TotalFiber),
            () => Assert.Equal(model.UnknownNutrients, response.UnknownNutrients),
            () => Assert.Equal("source-revision", response.MealRevision),
            () => Assert.Equal(new[] { "Rice" }, response.ItemNames),
            () => Assert.Equal(id, response.Id),
            () => Assert.Equal(mealId, response.MealId),
            () => Assert.Equal("Breakfast", response.Name),
            () => Assert.Equal(createdAt, response.CreatedAtUtc),
            () => Assert.Equal(mealDate, response.MealDate),
            () => Assert.Equal("Breakfast", response.MealType),
            () => Assert.Equal(450, response.TotalCalories),
            () => Assert.Equal(30, response.TotalProteins),
            () => Assert.Equal(15, response.TotalFats),
            () => Assert.Equal(55, response.TotalCarbs),
            () => Assert.Equal(3, response.ItemCount));
    }
}

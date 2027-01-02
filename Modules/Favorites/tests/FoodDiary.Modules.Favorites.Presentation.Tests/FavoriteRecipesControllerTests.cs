using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Queries.GetFavoriteRecipePage;
using FoodDiary.Presentation.Api.Tests;
using FoodDiary.Results;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Commands.AddFavoriteRecipe;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Commands.UpdateFavoriteRecipe;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Queries.LookupFavoriteRecipes;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Commands.RemoveFavoriteRecipe;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Models;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Queries.IsRecipeFavorite;
using FoodDiary.Mediator;
using FoodDiary.Modules.Favorites.Presentation.Features.FavoriteRecipes.Controllers;
using FoodDiary.Modules.Favorites.Presentation.Features.FavoriteRecipes.Requests;
using FoodDiary.Modules.Favorites.Presentation.Contracts.Features.FavoriteRecipes.Responses;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Favorites.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class FavoriteRecipesControllerTests {
    [Fact]
    public async Task Lookup_OnlyReturnsFavoriteAndRecipeIdsAsync() {
        var userId = Guid.NewGuid();
        var favorite = new FavoriteRecipeLinkModel(Guid.NewGuid(), Guid.NewGuid(), 1.25, "revision");
        IRequest<Result<IReadOnlyList<FavoriteRecipeLinkModel>>>? sent = null;
        ISender sender = SubstituteSender.Create(Result.Success<IReadOnlyList<FavoriteRecipeLinkModel>>([favorite]), request => sent = request);
        var request = new LookupFavoriteRecipesHttpQuery { RecipeIds = [favorite.RecipeId] };
        OkObjectResult ok = Assert.IsType<OkObjectResult>(await CreateController(sender).Lookup(userId, request));
        LookupFavoriteRecipesQuery query = Assert.IsType<LookupFavoriteRecipesQuery>(sent);
        Assert.Equal(userId, query.UserId);
        Assert.Equal(favorite.RecipeId, Assert.Single(query.RecipeIds));
        Assert.Equal(new FavoriteRecipeLookupHttpResponse(favorite.Id, favorite.RecipeId),
            Assert.Single(Assert.IsType<FavoriteRecipeLookupHttpResponse[]>(ok.Value)));
    }

    [Fact]
    public async Task Update_PreservesNullResetAndExpectedRevisionAsync() {
        var owner = Guid.NewGuid();
        FavoriteRecipeModel favorite = CreateFavorite() with {
            ServingRevision = "revision",
            UnknownNutrients = ["Fiber"],
            CookedWeightGrams = 350,
            TotalAlcohol = 3,
        };
        IRequest<Result<FavoriteRecipeModel>>? sent = null;
        ISender sender = SubstituteSender.Create(Result.Success(favorite), request => sent = request);
        var request = new UpdateFavoriteRecipeHttpRequest(PreferredServings: null, "revision");
        OkObjectResult ok = Assert.IsType<OkObjectResult>(await CreateController(sender).Update(favorite.Id, owner, request));
        Assert.Equal(new UpdateFavoriteRecipeCommand(owner, favorite.Id, PreferredServings: null, "revision"), Assert.IsType<UpdateFavoriteRecipeCommand>(sent));
        FavoriteRecipeHttpResponse response = Assert.IsType<FavoriteRecipeHttpResponse>(ok.Value);
        Assert.Null(response.PreferredServings);
        Assert.Equal("revision", response.ServingRevision);
        Assert.Equal(350, response.CookedWeightGrams);
        Assert.Equal(3, response.TotalAlcohol);
        Assert.Equal("Fiber", Assert.Single(response.UnknownNutrients));
    }

    [Fact]
    public async Task GetPage_SendsQueryAndReturnsFavorites() {
        FavoriteRecipeModel favorite = CreateFavorite();
        IRequest<Result<PagedResponse<FavoriteRecipeModel>>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success(new PagedResponse<FavoriteRecipeModel>([favorite], 1, 10, 1, 1)), request => sentRequest = request);
        FavoriteRecipesController controller = CreateController(sender);
        var userId = Guid.NewGuid();

        IActionResult result = await controller.GetPage(userId, new GetFavoriteRecipePageHttpQuery());

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        PagedHttpResponse<FavoriteRecipeHttpResponse> response = Assert.IsType<PagedHttpResponse<FavoriteRecipeHttpResponse>>(ok.Value);
        Assert.Single(response.Data);
        Assert.Equal(favorite.Id, response.Data[0].Id);
        GetFavoriteRecipePageQuery query = Assert.IsType<GetFavoriteRecipePageQuery>(sentRequest);
        Assert.Equal(userId, query.UserId);
    }

    [Fact]
    public async Task IsFavorite_SendsQueryAndReturnsFlag() {
        IRequest<Result<bool>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success(value: true), request => sentRequest = request);
        FavoriteRecipesController controller = CreateController(sender);
        var userId = Guid.NewGuid();
        var recipeId = Guid.NewGuid();

        IActionResult result = await controller.IsFavorite(recipeId, userId);

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        Assert.Equal(true, ok.Value);
        IsRecipeFavoriteQuery query = Assert.IsType<IsRecipeFavoriteQuery>(sentRequest);
        Assert.Equal(userId, query.UserId);
        Assert.Equal(recipeId, query.RecipeId);
    }

    [Fact]
    public async Task Add_SendsCommandAndReturnsFavorite() {
        FavoriteRecipeModel favorite = CreateFavorite();
        IRequest<Result<FavoriteRecipeModel>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success(favorite), request => sentRequest = request);
        FavoriteRecipesController controller = CreateController(sender);
        var userId = Guid.NewGuid();
        var recipeId = Guid.NewGuid();
        var request = new AddFavoriteRecipeHttpRequest(recipeId, "Dinner");

        IActionResult result = await controller.Add(userId, request);

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        FavoriteRecipeHttpResponse response = Assert.IsType<FavoriteRecipeHttpResponse>(ok.Value);
        Assert.Equal(favorite.Id, response.Id);
        AddFavoriteRecipeCommand command = Assert.IsType<AddFavoriteRecipeCommand>(sentRequest);
        Assert.Equal(userId, command.UserId);
        Assert.Equal(recipeId, command.RecipeId);
        Assert.Equal("Dinner", command.Name);
    }

    [Fact]
    public async Task Remove_SendsCommandAndReturnsNoContent() {
        IRequest<Result>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success(), request => sentRequest = request);
        FavoriteRecipesController controller = CreateController(sender);
        var userId = Guid.NewGuid();
        var favoriteRecipeId = Guid.NewGuid();

        IActionResult result = await controller.Remove(favoriteRecipeId, userId);

        Assert.IsType<NoContentResult>(result);
        RemoveFavoriteRecipeCommand command = Assert.IsType<RemoveFavoriteRecipeCommand>(sentRequest);
        Assert.Equal(userId, command.UserId);
        Assert.Equal(favoriteRecipeId, command.FavoriteRecipeId);
    }

    [Fact]
    public async Task GetPage_PreservesOwnerSearchPaginationAndMapsItems() {
        var owner = Guid.NewGuid();
        FavoriteRecipeModel favorite = CreateFavorite();
        var page = new PagedResponse<FavoriteRecipeModel>([favorite], 2, 10, 3, 21);
        IRequest<Result<PagedResponse<FavoriteRecipeModel>>>? sent = null;
        FavoriteRecipesController controller = CreateController(SubstituteSender.Create(Result.Success(page), request => sent = request));

        OkObjectResult result = Assert.IsType<OkObjectResult>(await controller.GetPage(owner, new GetFavoriteRecipePageHttpQuery(2, 10, "rice")));

        GetFavoriteRecipePageQuery query = Assert.IsType<GetFavoriteRecipePageQuery>(sent);
        PagedHttpResponse<FavoriteRecipeHttpResponse> response = Assert.IsType<PagedHttpResponse<FavoriteRecipeHttpResponse>>(result.Value);
        Assert.Multiple(
            () => Assert.Equal(owner, query.UserId),
            () => Assert.Equal("rice", query.Search),
            () => Assert.Equal(2, query.Page),
            () => Assert.Equal(10, query.Limit),
            () => Assert.Equal(2, response.Page),
            () => Assert.Equal(10, response.Limit),
            () => Assert.Equal(3, response.TotalPages),
            () => Assert.Equal(21, response.TotalItems),
            () => Assert.Equal(favorite.Id, Assert.Single(response.Data).Id));
    }
    private static FavoriteRecipesController CreateController(ISender sender) =>
        new(sender) {
            ControllerContext = new ControllerContext {
                HttpContext = new DefaultHttpContext(),
            },
        };

    private static FavoriteRecipeModel CreateFavorite() =>
        new(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "Dinner",
            DateTime.UtcNow.AddDays(-1),
            "Soup",
            "https://cdn.example/soup.png",
            TotalCalories: 320,
            Servings: 2,
            TotalTimeMinutes: 25,
            IngredientCount: 7);
}

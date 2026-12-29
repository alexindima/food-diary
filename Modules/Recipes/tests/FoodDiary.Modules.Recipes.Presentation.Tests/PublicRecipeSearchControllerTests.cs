using System.Security.Claims;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Mediator;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Application.Queries.GetPublicRecipes;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Presentation.Controllers;
using FoodDiary.Modules.Recipes.Presentation.Requests;
using FoodDiary.Modules.Recipes.Presentation.Responses;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Presentation.Api.Tests;
using FoodDiary.Results;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Recipes.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class PublicRecipeSearchControllerTests {
    [Fact]
    public async Task Search_SendsSmartSnackCriteriaAndReturnsBothSizesWithReasonsAsync() {
        var item = new PublicRecipeModel(Guid.NewGuid(), "Rice", Description: null, Category: null, ImageUrl: null, [], PrepTime: null, CookTime: null, 2,
            1120, 80, 32, 128, 0, 0, 0, []) {
            Suggestion = new RecipePortionSuggestion(0.25, "balanced", "snack", 0.75, "calories"),
        };
        IRequest<Result<PagedResponse<PublicRecipeModel>>>? captured = null;
        ISender sender = SubstituteSender.Create(
            Result.Success(new PagedResponse<PublicRecipeModel>([item], 1, 20, 1, 1)), request => captured = request);
        var controller = new PublicRecipesController(sender) {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() },
        };
        var request = new PublicRecipeSearchHttpRequest(RemainingCalories: 480, SmartPortions: true, Snack: true, SnackCalories: 200);
        OkObjectResult ok = Assert.IsType<OkObjectResult>(await controller.Search(request));
        GetPublicRecipesQuery query = Assert.IsType<GetPublicRecipesQuery>(captured);
        PublicRecipeHttpResponse result = Assert.Single(Assert.IsType<PagedHttpResponse<PublicRecipeHttpResponse>>(ok.Value).Data);
        Assert.Multiple(
            () => Assert.Equal(new RecipeServingFilters(RemainingCalories: 480, SmartPortions: true, Snack: true, SnackCalories: 200), query.Serving),
            () => Assert.Equal(0.25, result.RecommendedPortions),
            () => Assert.Equal(0.75, result.AlternatePortions),
            () => Assert.Equal("balanced", result.PortionGroup),
            () => Assert.Equal("snack", result.PortionReason),
            () => Assert.Equal("calories", result.AlternateReason));
    }

    [Theory]
    [InlineData(true, "soups", "soups")]
    [InlineData(true, "", null)]
    [InlineData(false, null, null)]
    public async Task Search_MapsServingCriteriaAndUsesOnlyAuthenticatedViewerAsync(
        bool authenticated, string? category, string? expectedCategory) {
        var viewer = Guid.NewGuid();
        var identity = new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, viewer.ToString())],
            authenticated ? "test" : null);
        IRequest<Result<PagedResponse<PublicRecipeModel>>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(
            Result.Success(new PagedResponse<PublicRecipeModel>([], Page: 2, Limit: 5, TotalPages: 0, TotalItems: 0)),
            request => sentRequest = request);
        var controller = new PublicRecipesController(sender) {
            ControllerContext = new ControllerContext {
                HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(identity) },
            },
        };
        var request = new PublicRecipeSearchHttpRequest(
            Page: 2, Limit: 5, Search: "soup", Category: category, MaxTotalTime: 15, SortBy: "fastest", Language: "en",
            MaxCaloriesPerServing: 500, MinProteinPerServing: 25, RemainingCalories: 450, RemainingProtein: 30,
            RemainingFat: 18, RemainingCarbs: 42, FavoritesOnly: true);

        OkObjectResult ok = Assert.IsType<OkObjectResult>(await controller.Search(request));
        PagedHttpResponse<PublicRecipeHttpResponse> response = Assert.IsType<PagedHttpResponse<PublicRecipeHttpResponse>>(ok.Value);
        Assert.Equal(2, response.Page);
        Assert.Equal(5, response.Limit);
        GetPublicRecipesQuery query = Assert.IsType<GetPublicRecipesQuery>(sentRequest);
        Assert.Equal(authenticated ? viewer : (Guid?)null, query.ViewerId);
        Assert.True(query.FavoritesOnly);
        Assert.Equal("soup", query.Search);
        Assert.Equal(expectedCategory, query.Category);
        Assert.Equal(15, query.MaxTotalTime);
        Assert.Equal("fastest", query.SortBy);
        Assert.Equal("en", query.Language);
        Assert.NotNull(query.Serving);
        Assert.Equal(500, query.Serving.MaxCaloriesPerServing);
        Assert.Equal(25, query.Serving.MinProteinPerServing);
        Assert.Equal(450, query.Serving.RemainingCalories);
        Assert.Equal(30, query.Serving.RemainingProtein);
        Assert.Equal(18, query.Serving.RemainingFat);
        Assert.Equal(42, query.Serving.RemainingCarbs);
    }
}

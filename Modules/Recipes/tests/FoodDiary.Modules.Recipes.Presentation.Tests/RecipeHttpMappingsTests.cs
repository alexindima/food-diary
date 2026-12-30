using FoodDiary.Modules.Recipes.Presentation.Mappings;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Models;
using FoodDiary.Modules.Recipes.Application.Commands.CreateRecipe;
using FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Application.Queries.ExploreRecipes;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecentRecipes;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipeById;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipes;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipesOverview;

using FoodDiary.Modules.Recipes.Presentation.Requests;
using FoodDiary.Modules.Recipes.Presentation.Responses;

namespace FoodDiary.Modules.Recipes.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class RecipeHttpMappingsTests {
    [Fact]
    public void GetRecipesHttpQuery_ToQuery_MapsAllFields() {
        var userId = Guid.NewGuid();
        var request = new GetRecipesHttpQuery(
            Page: 2,
            Limit: 25,
            Search: "soup",
            IncludePublic: false,
            Category: "main_courses",
            MaxTotalTime: 30,
            CaloriesFrom: 0,
            CaloriesTo: -1);

        GetRecipesQuery query = request.ToQuery(userId);

        Assert.Multiple(
            () => Assert.Equal(userId, query.UserId),
            () => Assert.Equal(2, query.Page),
            () => Assert.Equal(25, query.Limit),
            () => Assert.Equal("soup", query.Search),
            () => Assert.False(query.IncludePublic),
            () => Assert.Equal("main_courses", query.Category),
            () => Assert.Equal(30, query.MaxTotalTime),
            () => Assert.Equal(0, query.CaloriesFrom),
            () => Assert.Null(query.CaloriesTo));
    }

    [Fact]
    public void GetRecipesOverviewHttpQuery_ToQuery_NormalizesPagingAndLimits() {
        var userId = Guid.NewGuid();
        var request = new GetRecipesOverviewHttpQuery(
            Page: 0,
            Limit: 500,
            RecentLimit: 0,
            FavoriteLimit: 100,
            Search: "  salad  ",
            IncludePublic: true,
            CaloriesFrom: 120,
            CaloriesTo: 400,
            Scope: "favorites",
            SortBy: "fastest");

        GetRecipesOverviewQuery query = request.ToQuery(userId);

        Assert.Multiple(
            () => Assert.Equal(userId, query.UserId),
            () => Assert.Equal(1, query.Page),
            () => Assert.Equal(100, query.Limit),
            () => Assert.Equal("salad", query.Search),
            () => Assert.True(query.IncludePublic),
            () => Assert.Equal("favorites", query.Scope),
            () => Assert.Equal("fastest", query.SortBy),
            () => Assert.Equal(120, query.CaloriesFrom),
            () => Assert.Equal(400, query.CaloriesTo),
            () => Assert.Equal(1, query.RecentLimit),
            () => Assert.Equal(50, query.FavoriteLimit));
    }

    [Fact]
    public void RecipeQueries_MapIdsAndExploreOptions() {
        var userId = Guid.NewGuid();
        var recipeId = Guid.NewGuid();
        var recent = new GetRecentRecipesHttpQuery(Limit: 500, IncludePublic: false);
        var explore = new ExploreRecipesHttpQuery(
            Page: 3,
            Limit: 15,
            Search: "protein",
            Category: "breakfast",
            MaxPrepTime: 20,
            SortBy: "popular");

        GetRecentRecipesQuery recentQuery = recent.ToQuery(userId);
        GetRecipeByIdQuery byIdQuery = recipeId.ToQuery(userId, includePublic: true);
        ExploreRecipesQuery exploreQuery = explore.ToExploreQuery(userId);

        Assert.Multiple(
            () => Assert.Equal(userId, recentQuery.UserId),
            () => Assert.Equal(50, recentQuery.Limit),
            () => Assert.False(recentQuery.IncludePublic),
            () => Assert.Equal(userId, byIdQuery.UserId),
            () => Assert.Equal(recipeId, byIdQuery.RecipeId),
            () => Assert.True(byIdQuery.IncludePublic),
            () => Assert.True(byIdQuery.IncludeDraft),
            () => Assert.False(recipeId.ToQuery(userId, includePublic: true, includeDraft: false).IncludeDraft),
            () => Assert.Equal(userId, exploreQuery.UserId),
            () => Assert.Equal(3, exploreQuery.Page),
            () => Assert.Equal(15, exploreQuery.Limit),
            () => Assert.Equal("protein", exploreQuery.Search),
            () => Assert.Equal("breakfast", exploreQuery.Category),
            () => Assert.Equal(20, exploreQuery.MaxPrepTime),
            () => Assert.Equal("popular", exploreQuery.SortBy));
    }

    [Fact]
    public void CreateRecipeRequest_ToCommand_MapsAllFieldsAndSteps() {
        var userId = Guid.NewGuid();
        var imageAssetId = Guid.NewGuid();
        var stepAssetId = Guid.NewGuid();
        var productId = Guid.NewGuid();
        var nestedRecipeId = Guid.NewGuid();
        var request = new CreateRecipeHttpRequest(
            Name: "Tomato Soup",
            Description: "Creamy soup",
            Comment: "Serve hot",
            Category: "main_courses",
            ImageUrl: "https://cdn.example/soup.png",
            ImageAssetId: imageAssetId,
            PrepTime: 15,
            CookTime: 35,
            Servings: 4,
            Visibility: "Private",
            CalculateNutritionAutomatically: true,
            ManualCalories: 220,
            ManualProteins: 8,
            ManualFats: 6,
            ManualCarbs: 30,
            ManualFiber: 4,
            ManualAlcohol: 0,
            Steps: [
                new RecipeStepHttpRequest(
                    Title: "Prep",
                    Description: "Chop vegetables",
                    Ingredients: [
                        new RecipeIngredientHttpRequest(productId, NestedRecipeId: null, 200),
                        new RecipeIngredientHttpRequest(ProductId: null, nestedRecipeId, 50) { ExpectedRecipeRevision = "observed" },
                    ],
                    ImageUrl: "https://cdn.example/step-1.png",
                    ImageAssetId: stepAssetId),
            ]);

        CreateRecipeCommand command = request.ToCommand(userId);

        Assert.Multiple(
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal(request.Name, command.Name),
            () => Assert.Equal(request.Description, command.Description),
            () => Assert.Equal(request.Comment, command.Comment),
            () => Assert.Equal(request.Category, command.Category),
            () => Assert.Equal(request.ImageUrl, command.ImageUrl),
            () => Assert.Equal(request.ImageAssetId, command.ImageAssetId),
            () => Assert.Equal(request.PrepTime, command.PrepTime),
            () => Assert.Equal(request.CookTime, command.CookTime),
            () => Assert.Equal(request.Servings, command.Servings),
            () => Assert.Equal(request.Visibility, command.Visibility),
            () => Assert.Equal(request.CalculateNutritionAutomatically, command.CalculateNutritionAutomatically),
            () => Assert.Equal(request.ManualCalories, command.ManualCalories),
            () => Assert.Equal(request.ManualProteins, command.ManualProteins),
            () => Assert.Equal(request.ManualFats, command.ManualFats),
            () => Assert.Equal(request.ManualCarbs, command.ManualCarbs),
            () => Assert.Equal(request.ManualFiber, command.ManualFiber),
            () => Assert.Equal(request.ManualAlcohol, command.ManualAlcohol));

        RecipeStepInput step = Assert.Single(command.Steps);
        Assert.Multiple(
            () => Assert.Equal(1, step.Order),
            () => Assert.Equal("Prep", step.Title),
            () => Assert.Equal("Chop vegetables", step.Description),
            () => Assert.Equal("https://cdn.example/step-1.png", step.ImageUrl),
            () => Assert.Equal(stepAssetId, step.ImageAssetId));

        RecipeIngredientInput firstIngredient = step.Ingredients[0];
        Assert.Multiple(
            () => Assert.Equal(productId, firstIngredient.ProductId),
            () => Assert.Null(firstIngredient.NestedRecipeId),
            () => Assert.Equal(200, firstIngredient.Amount));

        RecipeIngredientInput secondIngredient = step.Ingredients[1];
        Assert.Multiple(
            () => Assert.Null(secondIngredient.ProductId),
            () => Assert.Equal(nestedRecipeId, secondIngredient.NestedRecipeId),
            () => Assert.Equal("observed", secondIngredient.ExpectedRecipeRevision),
            () => Assert.Equal(50, secondIngredient.Amount));
    }

    [Fact]
    public void CreateRecipeRequest_ToCommand_PreservesNullNestedElementsForApplicationValidation() {
        var request = new CreateRecipeHttpRequest(
            Name: "Soup",
            Description: null,
            Comment: null,
            Category: null,
            ImageUrl: null,
            ImageAssetId: null,
            PrepTime: null,
            CookTime: null,
            Servings: 1,
            Visibility: "Private",
            CalculateNutritionAutomatically: true,
            ManualCalories: null,
            ManualProteins: null,
            ManualFats: null,
            ManualCarbs: null,
            ManualFiber: null,
            ManualAlcohol: null,
            Steps: [
                null!,
                new RecipeStepHttpRequest(
                    Title: null,
                    Description: "Mix",
                    Ingredients: [null!],
                    ImageUrl: null,
                    ImageAssetId: null),
            ]);

        CreateRecipeCommand command = request.ToCommand(Guid.NewGuid());

        Assert.Null(command.Steps[0]);
        Assert.Null(command.Steps[1].Ingredients[0]);
    }

    [Fact]
    public void UpdateRecipeRequest_ToCommand_MapsNullableSteps() {
        var userId = Guid.NewGuid();
        var recipeId = Guid.NewGuid();
        var imageAssetId = Guid.NewGuid();
        var request = new UpdateRecipeHttpRequest(
            Name: "Updated Soup",
            Description: "Updated description",
            ClearDescription: true,
            Comment: "Updated comment",
            ClearComment: false,
            Category: "main_courses",
            ClearCategory: true,
            ImageUrl: "https://cdn.example/updated-soup.png",
            ClearImageUrl: false,
            ImageAssetId: imageAssetId,
            ClearImageAssetId: true,
            PrepTime: 10,
            CookTime: 25,
            Servings: 2,
            Visibility: "Public",
            CalculateNutritionAutomatically: false,
            ManualCalories: 180,
            ManualProteins: 5,
            ManualFats: 7,
            ManualCarbs: 22,
            ManualFiber: 3,
            ManualAlcohol: 0,
            Steps: null);

        UpdateRecipeCommand command = request.ToCommand(userId, recipeId, "edit-revision");
        Assert.Equal("edit-revision", command.ExpectedRevision);

        Assert.Multiple(
            () => Assert.Null(command.LanguageConfirmed),
            () => Assert.False((request with { LanguageConfirmed = false }).ToCommand(userId, recipeId, "edit-revision").LanguageConfirmed),
            () => Assert.True((request with { LanguageConfirmed = true }).ToCommand(userId, recipeId, "edit-revision").LanguageConfirmed),
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal(recipeId, command.RecipeId),
            () => Assert.Equal(request.Name, command.Name),
            () => Assert.Equal(request.Description, command.Description),
            () => Assert.Equal(request.ClearDescription, command.ClearDescription),
            () => Assert.Equal(request.Comment, command.Comment),
            () => Assert.Equal(request.ClearComment, command.ClearComment),
            () => Assert.Equal(request.Category, command.Category),
            () => Assert.Equal(request.ClearCategory, command.ClearCategory),
            () => Assert.Equal(request.ImageUrl, command.ImageUrl),
            () => Assert.Equal(request.ClearImageUrl, command.ClearImageUrl),
            () => Assert.Equal(request.ImageAssetId, command.ImageAssetId),
            () => Assert.Equal(request.ClearImageAssetId, command.ClearImageAssetId),
            () => Assert.Equal(request.PrepTime, command.PrepTime),
            () => Assert.Equal(request.CookTime, command.CookTime),
            () => Assert.Equal(request.Servings, command.Servings),
            () => Assert.Equal(request.Visibility, command.Visibility),
            () => Assert.Equal(request.CalculateNutritionAutomatically, command.CalculateNutritionAutomatically),
            () => Assert.Equal(request.ManualCalories, command.ManualCalories),
            () => Assert.Equal(request.ManualProteins, command.ManualProteins),
            () => Assert.Equal(request.ManualFats, command.ManualFats),
            () => Assert.Equal(request.ManualCarbs, command.ManualCarbs),
            () => Assert.Equal(request.ManualFiber, command.ManualFiber),
            () => Assert.Equal(request.ManualAlcohol, command.ManualAlcohol),
            () => Assert.Null(command.Steps),
            () => Assert.False(command.ClearPrepTime),
            () => Assert.False(command.ClearCookTime));

        UpdateRecipeCommand clearCommand = (request with {
            PrepTime = null,
            CookTime = null,
            ClearPrepTime = true,
            ClearCookTime = true,
        }).ToCommand(userId, recipeId, "edit-revision");

        Assert.Multiple(
            () => Assert.True(clearCommand.ClearPrepTime),
            () => Assert.True(clearCommand.ClearCookTime),
            () => Assert.Null(clearCommand.PrepTime),
            () => Assert.Null(clearCommand.CookTime));
    }

    [Fact]
    public void RecipeModel_ToHttpResponse_MapsFavoriteFieldsAndSteps() {
        var favoriteRecipeId = Guid.NewGuid();
        var stepId = Guid.NewGuid();
        var ingredientId = Guid.NewGuid();
        var model = new RecipeModel(
            Guid.NewGuid(),
            "Chicken Soup",
            "Rich broth",
            "Owner note",
            "main_courses",
            "https://cdn.example/soup.png",
            ImageAssetId: null,
            15,
            30,
            3,
            320,
            24,
            12,
            28,
            4,
            0,
            IsNutritionAutoCalculated: true,
            ManualCalories: null,
            ManualProteins: null,
            ManualFats: null,
            ManualCarbs: null,
            ManualFiber: null,
            ManualAlcohol: null,
            "Private",
            7,
            DateTime.UtcNow,
            IsOwnedByCurrentUser: true,
            85,
            "green",
            [
                new RecipeStepModel(
                    stepId,
                    1,
                    "Prep",
                    "Boil water",
                    "https://cdn.example/step.png",
                    ImageAssetId: null,
                    [
                        new RecipeIngredientModel(
                            ingredientId,
                            200,
                            Guid.NewGuid(),
                            "Chicken",
                            "G",
                            100,
                            165,
                            31,
                            3.6,
                            0,
                            0,
                            0,
                            NestedRecipeId: null,
                            NestedRecipeName: null,
                            NestedRecipeServings: null,
                            NestedRecipeTotalCalories: null,
                            NestedRecipeTotalProteins: null,
                            NestedRecipeTotalFats: null,
                            NestedRecipeTotalCarbs: null,
                            NestedRecipeTotalFiber: null,
                            NestedRecipeTotalAlcohol: null),
                    ]),
            ],
            IsFavorite: true,
            favoriteRecipeId);

        RecipeHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(model.Id, response.Id),
            () => Assert.True(response.IsFavorite),
            () => Assert.Equal(favoriteRecipeId, response.FavoriteRecipeId),
            () => Assert.Equal(model.QualityScore, response.QualityScore));
        Assert.Single(response.Steps);
        Assert.Single(response.Steps[0].Ingredients);
    }

    [Fact]
    public void RecipeOverviewModel_ToHttpResponse_MapsNestedCollections() {
        var recipe = new RecipeModel(
            Guid.NewGuid(),
            "Protein Pancakes",
            Description: null,
            Comment: null,
            "Breakfast",
            ImageUrl: null,
            ImageAssetId: null,
            10,
            15,
            2,
            430,
            30,
            12,
            40,
            5,
            0,
            IsNutritionAutoCalculated: false,
            430,
            30,
            12,
            40,
            5,
            0,
            "Private",
            4,
            DateTime.UtcNow,
            IsOwnedByCurrentUser: false,
            68,
            "yellow",
            [],
            IsFavorite: false,
            FavoriteRecipeId: null);
        var favorite = new FavoriteRecipeModel(
            Guid.NewGuid(),
            recipe.Id,
            "Morning pancakes",
            DateTime.UtcNow,
            recipe.Name,
            recipe.ImageUrl,
            recipe.TotalCalories,
            recipe.Servings,
            25,
            3);
        var overview = new RecipeOverviewModel(
            [recipe],
            new PagedResponse<RecipeModel>([recipe], 1, 10, 1, 1),
            [favorite],
            1);

        RecipeOverviewHttpResponse response = overview.ToHttpResponse();

        Assert.Single(response.RecentItems);
        Assert.Single(response.AllRecipes.Data);
        Assert.Single(response.FavoriteItems);
        Assert.Multiple(
            () => Assert.Equal(1, response.FavoriteTotalCount),
            () => Assert.Equal(recipe.Id, response.AllRecipes.Data[0].Id),
            () => Assert.Equal(favorite.Id, response.FavoriteItems[0].Id));
    }
}

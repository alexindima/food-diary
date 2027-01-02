using System.ComponentModel;
using System.Text.Json;
using FoodDiary.Mediator;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipeById;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipes;
using FoodDiary.Modules.Recipes.Application.Queries.GetPublicRecipe;
using FoodDiary.Modules.Recipes.Application.Queries.GetPublicRecipes;
using FoodDiary.Modules.Recipes.Presentation.Mappings;
using FoodDiary.Modules.Recipes.Presentation.Requests;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Results;
using Microsoft.AspNetCore.Http;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace FoodDiary.Modules.Recipes.Presentation.Plugin;

[McpServerToolType]
public sealed class RecipePluginTools(ISender sender, IHttpContextAccessor http, RecipePluginLinks links,
    IPluginImageImporter images) {
    private const string ReadSecurity = "[{\"type\":\"oauth2\",\"scopes\":[\"" + RecipePluginAccess.ReadRecipesScope + "\"]}]";

    [McpServerTool(Name = RecipePluginAccess.RecipeTool, Title = "Save private recipe", ReadOnly = false, Destructive = false, OpenWorld = false)]
    [McpMeta("securitySchemes", JsonValue = "[{\"type\":\"oauth2\",\"scopes\":[\"" + RecipePluginAccess.RecipeScope + "\"]}]")]
    [Description("Save a private recipe to the connected FoodDiary account after the user asks to save it.")]
    public Task<CallToolResult> SavePrivateRecipeAsync(
        string name, int servings, IReadOnlyList<PluginRecipeStep> steps, CancellationToken cancellationToken) =>
        SaveRecipeAsync(name, servings, steps, cover: null, cancellationToken);

    [McpServerTool(Name = RecipePluginAccess.RecipeWithCoverTool, Title = "Save private recipe with cover",
        ReadOnly = false, Destructive = false, OpenWorld = true, Idempotent = true)]
    [McpMeta("securitySchemes", JsonValue = "[{\"type\":\"oauth2\",\"scopes\":[\"" + RecipePluginAccess.CreateRecipesWithCoverScope + "\"]}]")]
    [McpMeta("openai/fileParams", JsonValue = "[\"cover\"]")]
    [Description("Save a new private recipe and its selected cover image from this ChatGPT conversation into FoodDiary after the user asks.")]
    public Task<CallToolResult> SavePrivateRecipeWithCoverAsync(
        string name, int servings, IReadOnlyList<PluginRecipeStep> steps, PluginImageFile cover, CancellationToken cancellationToken) =>
        cover is null ? Task.FromResult(Error("Choose an image file for the recipe cover.")) :
            SaveRecipeAsync(name, servings, steps, cover, cancellationToken);

    private async Task<CallToolResult> SaveRecipeAsync(
        string name, int servings, IReadOnlyList<PluginRecipeStep> steps, PluginImageFile? cover, CancellationToken cancellationToken) {
        if (string.IsNullOrWhiteSpace(name) || servings <= 0 ||
            steps is not { Count: > 0 } || steps.Count > 30 ||
            steps.Any(static step => step?.Ingredients is null ||
                step.Ingredients.Any(static ingredient => ingredient?.IsValid() != true))) {
            return Error("Provide a recipe name, servings, and cooking steps with valid ingredient names.");
        }

        Guid owner = RecipePluginAccess.GetOwner(http.HttpContext!.User);
        Guid? imageAssetId = null;
        if (cover is not null && (imageAssetId = await images.ImportAsync(owner, cover, cancellationToken)) is null) {
            return Error("FoodDiary could not save the selected recipe cover. Choose a JPEG, PNG, or WebP file and retry.");
        }

        var webRequest = new CreateRecipeHttpRequest(
            name, Description: null, Comment: null, Category: null, ImageUrl: null, ImageAssetId: imageAssetId,
            PrepTime: null, CookTime: null, servings, "Private", CalculateNutritionAutomatically: true,
            ManualCalories: null, ManualProteins: null, ManualFats: null, ManualCarbs: null,
            ManualFiber: null, ManualAlcohol: null, steps.Select(ToHttpStep).ToArray());
        Result<RecipeModel> result = await sender.Send(webRequest.ToCommand(owner), cancellationToken);
        if (result.IsFailure) {
            return Error("FoodDiary could not save this recipe. Check the name, portions, steps, and ingredient details.");
        }

        RecipeModel recipe = result.Value;
        if (cover is not null) {
            return Reply(new {
                id = recipe.Id,
                name = recipe.Name,
                visibility = "Private",
                hasCover = recipe.ImageAssetId.HasValue,
                servingRevision = recipe.ServingRevision,
                editUrl = links.Recipe(recipe.Id).AbsoluteUri,
            });
        }
        return Reply(new {
            id = recipe.Id,
            name = recipe.Name,
            visibility = "Private",
            servingRevision = recipe.ServingRevision,
            editUrl = links.Recipe(recipe.Id).AbsoluteUri,
        });
    }

    [McpServerTool(Name = RecipePluginAccess.SearchRecipesTool, Title = "Find FoodDiary recipes", ReadOnly = true, Destructive = false, OpenWorld = false)]
    [McpMeta("securitySchemes", JsonValue = ReadSecurity)]
    [Description("Find saved recipes or search the FoodDiary public recipe catalog for meal planning. Returns recipe summaries and IDs for get_recipe.")]
    public async Task<CallToolResult> SearchRecipesAsync(CancellationToken cancellationToken,
        [Description("Words from the recipe name or description. Omit to browse recent results.")] string? query = null,
        [Description("mine for your own recipes or catalog for public recipes.")] string source = "mine",
        int page = 1, int limit = 10) {
        if (query?.Trim().Length > 160 || page is < 1 or > 100 || limit is < 1 or > 20) {
            return Error("Use a search of up to 160 characters, a page from 1 to 100, and a limit from 1 to 20.");
        }
        if (string.Equals(source, "catalog", StringComparison.Ordinal)) {
            Result<PagedResponse<PublicRecipeModel>> catalog = await sender.Send(
                new GetPublicRecipesQuery(page, limit, query, Category: null, MaxTotalTime: null,
                    ViewerId: RecipePluginAccess.GetOwner(http.HttpContext!.User)), cancellationToken);
            return SearchResult(catalog, static recipe =>
                new { id = recipe.Id, name = recipe.Name, servings = recipe.Servings, servingRevision = recipe.ServingRevision, category = recipe.Category });
        }
        if (!string.Equals(source, "mine", StringComparison.Ordinal)) {
            return Error("Choose mine or catalog as the recipe source.");
        }
        Guid owner = RecipePluginAccess.GetOwner(http.HttpContext!.User);
        Result<PagedResponse<RecipeModel>> own = await sender.Send(
            new GetRecipesQuery(owner, page, limit, query, IncludePublic: false), cancellationToken);
        return SearchResult(own, static recipe =>
            new { id = recipe.Id, name = recipe.Name, servings = recipe.Servings, servingRevision = recipe.ServingRevision, category = recipe.Category });
    }

    [McpServerTool(Name = RecipePluginAccess.GetRecipeTool, Title = "Read FoodDiary recipe", ReadOnly = true, Destructive = false, OpenWorld = false)]
    [McpMeta("securitySchemes", JsonValue = ReadSecurity)]
    [Description("Read the portions, ingredients, and instructions of a recipe you own or that appears in the FoodDiary public catalog.")]
    public async Task<CallToolResult> GetRecipeAsync(Guid recipeId, CancellationToken cancellationToken) {
        Guid owner = RecipePluginAccess.GetOwner(http.HttpContext!.User);
        Result<RecipeModel> own = await sender.Send(new GetRecipeByIdQuery(owner, recipeId, IncludePublic: false), cancellationToken);
        if (own.IsSuccess) {
            return OwnRecipe(own.Value);
        }
        Result<PublicRecipeModel> catalog = await sender.Send(new GetPublicRecipeQuery(recipeId, owner), cancellationToken);
        return catalog.IsSuccess ? CatalogRecipe(catalog.Value) : Error("FoodDiary could not find an accessible recipe with that ID.");
    }

    private static CallToolResult OwnRecipe(RecipeModel recipe) =>
        Reply(new {
            id = recipe.Id,
            name = recipe.Name,
            servings = recipe.Servings,
            servingRevision = recipe.ServingRevision,
            steps = recipe.Steps.Select(static step => new {
                stepNumber = step.StepNumber,
                title = step.Title,
                instruction = step.Instruction,
                ingredients = step.Ingredients.Select(static ingredient => new {
                    name = ingredient.TextName ?? ingredient.ProductName ?? ingredient.NestedRecipeName,
                    amount = ingredient.TextName is null && (ingredient.ProductName is not null || ingredient.NestedRecipeName is not null)
                        ? ingredient.Amount : (double?)null,
                    unit = ingredient.NestedRecipeName is not null ? "serving" : ingredient.ProductBaseUnit,
                    amountText = ingredient.AmountText,
                    nestedRecipeId = ingredient.NestedRecipeName is null ? null : ingredient.NestedRecipeId,
                }),
            }),
        });

    private static CallToolResult CatalogRecipe(PublicRecipeModel recipe) =>
        Reply(new {
            id = recipe.Id,
            name = recipe.Name,
            servings = recipe.Servings,
            servingRevision = recipe.ServingRevision,
            steps = recipe.Steps.Select(static step => new {
                stepNumber = step.StepNumber,
                title = step.Title,
                instruction = step.Instruction,
                ingredients = step.Ingredients.Select(static ingredient => new {
                    name = ingredient.Name,
                    amount = ingredient.Amount,
                    unit = ingredient.Unit,
                    amountText = ingredient.AmountText,
                    nestedRecipeId = ingredient.RecipeId,
                }),
            }),
        });

    private static CallToolResult SearchResult<T, TSummary>(Result<PagedResponse<T>> result, Func<T, TSummary> summarize) =>
        result.IsFailure ? Error("FoodDiary could not search recipes.") : Reply(new {
            recipes = result.Value.Data.Select(summarize),
            page = result.Value.Page,
            hasMore = result.Value.Page < result.Value.TotalPages,
        });

    private static CallToolResult Reply<T>(T value) {
        JsonElement payload = JsonSerializer.SerializeToElement(value);
        return new CallToolResult {
            Content = [new TextContentBlock { Text = payload.GetRawText() }],
            StructuredContent = payload,
        };
    }

    private static RecipeStepHttpRequest ToHttpStep(PluginRecipeStep step) => new(
        Title: null, step.Description, step.Ingredients.Select(static ingredient =>
            new RecipeIngredientHttpRequest(ingredient.ProductId, NestedRecipeId: null, ingredient.Amount ?? 0) {
                ExpectedProductRevision = ingredient.ExpectedProductRevision,
                ExpectedProductUnit = ingredient.ExpectedProductUnit,
                TextName = ingredient.ProductId is null ? ingredient.Name : null,
                AmountText = ingredient.AmountText,
            }).ToArray(), ImageUrl: null, ImageAssetId: null);

    private static CallToolResult Error(string text) => new() {
        IsError = true,
        Content = [new TextContentBlock { Text = text }],
    };

    public sealed record PluginRecipeStep(string Description, IReadOnlyList<PluginRecipeIngredient> Ingredients);
    public sealed record PluginRecipeIngredient(string? Name = null, string? AmountText = null,
        [property: Description("An accessible FoodDiary product ID returned by search_products.")] Guid? ProductId = null,
        [property: Description("Quantity in the product's own unit, g, ml or pcs. Required with productId.")] double? Amount = null,
        [property: Description("Pass the selected product's measurementRevision.")] int ExpectedProductRevision = 0,
        [property: Description("Pass the selected product's unit.")] string? ExpectedProductUnit = null) {
        internal bool IsValid() => ProductId is { } id
            ? id != Guid.Empty && Amount is > 0 and <= 1_000_000 && string.IsNullOrWhiteSpace(AmountText)
            : Amount is null && !string.IsNullOrWhiteSpace(Name);
    }
}

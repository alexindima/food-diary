using System.ComponentModel;
using System.Globalization;
using System.Text.Json;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Mediator;
using FoodDiary.Modules.Products.Application.Commands.CreateProduct;
using FoodDiary.Modules.Products.Application.Models;
using FoodDiary.Modules.Products.Application.Queries.GetProducts;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Results;
using Microsoft.AspNetCore.Http;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace FoodDiary.Modules.Products.Presentation.Plugin;

[McpServerToolType]
public sealed class ProductPluginTools(ISender sender, IHttpContextAccessor http, RecipePluginLinks links, IPluginImageImporter images) {
    [McpServerTool(Name = RecipePluginAccess.SearchProductsTool, Title = "Find FoodDiary products", ReadOnly = true,
        Destructive = false, OpenWorld = false)]
    [McpMeta("securitySchemes", JsonValue = "[{\"type\":\"oauth2\",\"scopes\":[\"" + RecipePluginAccess.ReadProductsScope + "\"]}]")]
    [Description("Search saved and public FoodDiary products by name, brand, or barcode. Returns IDs, units, and nutrition per base amount.")]
    public async Task<CallToolResult> SearchProductsAsync(
        [Description("A product name, brand, or barcode. Keep leading zeros in a barcode.")] string query,
        CancellationToken cancellationToken, bool includePublic = true, int page = 1, int limit = 10) {
        if (string.IsNullOrWhiteSpace(query) || query.Trim().Length > 160 || page is < 1 or > 100 || limit is < 1 or > 20) {
            return Error("Provide a search of up to 160 characters, a page from 1 to 100, and a limit from 1 to 20.");
        }

        var request = new GetProductsQuery(RecipePluginAccess.GetOwner(http.HttpContext!.User), page, limit,
            query.Trim(), includePublic) {
            Language = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName is "ru"
                ? ProductCatalogLanguage.Russian : ProductCatalogLanguage.English,
        };
        Result<PagedResponse<ProductModel>> result = await sender.Send(request, cancellationToken);
        return result.IsSuccess ? Reply(new {
            products = result.Value.Data.Select(ToProduct),
            result.Value.Page,
            result.Value.TotalPages,
            result.Value.TotalItems,
        }) : Error("FoodDiary could not search for products.");
    }

    [McpServerTool(Name = RecipePluginAccess.CreateProductTool, Title = "Create private FoodDiary product", ReadOnly = false,
        Destructive = false, OpenWorld = true, Idempotent = true)]
    [McpMeta("securitySchemes", JsonValue = "[{\"type\":\"oauth2\",\"scopes\":[\"" + RecipePluginAccess.CreateProductsScope + "\"]}]")]
    [McpMeta("openai/fileParams", JsonValue = "[\"photos\"]")]
    [Description("Save a private product when the user explicitly asks. Use confirmed nutrition per 100 g, 100 ml, or 1 piece.")]
    public async Task<CallToolResult> CreatePrivateProductAsync(
        string name,
        [Description("One of Meat, Fruit, Vegetable, Cheese, Dairy, Seafood, Grain, Beverage, Dessert, Other.")] string productType,
        [Description("g, ml, or pcs.")] string unit,
        [Description("100 for g or ml, or 1 for pcs.")] double baseAmount,
        [Description("Default serving quantity in the same unit.")] double defaultPortionAmount,
        ProductNutrition nutrition, CancellationToken cancellationToken, string? brand = null, string? barcode = null,
        [Description("Up to two product photo files selected by the user. The first is the primary photo.")] IReadOnlyList<PluginImageFile>? photos = null) {
        if (string.IsNullOrWhiteSpace(name) || nutrition?.IsComplete != true ||
            (unit, baseAmount) is not (("g" or "ml", 100) or ("pcs", 1))) {
            return Error("Provide a name and nutrition per 100 g, 100 ml, or 1 piece.");
        }

        if (photos is { Count: > 2 } || photos?.Any(static photo => photo is null) == true) {
            return Error("Choose up to two product photos.");
        }

        Guid owner = RecipePluginAccess.GetOwner(http.HttpContext!.User);
        List<Guid> assets = [];
        foreach (PluginImageFile photo in photos ?? []) {
            if (await images.ImportAsync(owner, photo, cancellationToken) is not { } assetId) {
                return Error("FoodDiary could not save a selected product photo. Choose a JPEG, PNG, or WebP file and retry.");
            }
            if (!assets.Contains(assetId)) {
                assets.Add(assetId);
            }
        }

        var command = new CreateProductCommand(
            owner, barcode, name, brand, productType,
            Category: null, Description: null, Comment: null, ImageUrl: null, ImageAssetId: assets.Count > 0 ? assets[0] : null,
            BaseUnit: unit, baseAmount, defaultPortionAmount, nutrition.CaloriesKcal!.Value,
            nutrition.ProteinG!.Value, nutrition.FatG!.Value, nutrition.CarbsG!.Value, nutrition.FiberG!.Value, nutrition.AlcoholG!.Value,
            Visibility: "Private") { ImageAssetIds = assets.Count > 0 ? assets : null };
        Result<ProductModel> result = await sender.Send(command, cancellationToken);
        return result.IsSuccess ? Reply(ToProduct(result.Value)) :
            Error("FoodDiary could not save the private product. Check the name, product type, portion, and nutrition values.");
    }

    private object ToProduct(ProductModel product) => new {
        product.Id,
        product.Name,
        product.Brand,
        product.Barcode,
        unit = product.BaseUnit.ToLowerInvariant(),
        product.MeasurementRevision,
        product.UnknownNutrients,
        product.BaseAmount,
        product.DefaultPortionAmount,
        product.Visibility,
        photoCount = product.Images.Count,
        editUrl = product.IsOwnedByCurrentUser ? links.Product(product.Id).AbsoluteUri : null,
        nutrition = new ProductNutrition(product.CaloriesPerBase, product.ProteinsPerBase, product.FatsPerBase,
            product.CarbsPerBase, product.FiberPerBase, product.AlcoholPerBase),
    };

    private static CallToolResult Reply(object value) {
        JsonElement payload = JsonSerializer.SerializeToElement(value, JsonSerializerOptions.Web);
        return new CallToolResult {
            Content = [new TextContentBlock { Text = payload.GetRawText() }],
            StructuredContent = payload,
        };
    }

    private static CallToolResult Error(string message) => new() {
        IsError = true,
        Content = [new TextContentBlock { Text = message }],
    };

    public sealed record ProductNutrition(double? CaloriesKcal, double? ProteinG, double? FatG, double? CarbsG,
        double? FiberG, double? AlcoholG) {
        internal bool IsComplete => CaloriesKcal.HasValue && ProteinG.HasValue && FatG.HasValue &&
            CarbsG.HasValue && FiberG.HasValue && AlcoholG.HasValue;
    }
}

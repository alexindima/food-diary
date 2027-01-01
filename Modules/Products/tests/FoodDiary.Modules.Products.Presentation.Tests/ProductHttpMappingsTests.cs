using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Models;
using FoodDiary.Modules.Products.Application.Commands.CreateProduct;
using FoodDiary.Modules.Products.Application.Commands.DeleteProduct;
using FoodDiary.Modules.Products.Application.Commands.DuplicateProduct;
using FoodDiary.Modules.Products.Application.Commands.UpdateProduct;
using FoodDiary.Modules.Products.Application.Models;
using FoodDiary.Modules.Products.Application.Queries.GetProductById;
using FoodDiary.Modules.Products.Application.Queries.GetProducts;
using FoodDiary.Modules.Products.Application.Queries.GetProductsOverview;
using FoodDiary.Modules.Products.Application.Queries.GetRecentProducts;
using FoodDiary.Modules.Products.Application.Queries.SearchProductSuggestions;
using FoodDiary.Modules.Products.Presentation.Mappings;
using FoodDiary.Modules.Products.Presentation.Requests;
using FoodDiary.Modules.Products.Presentation.Responses;

namespace FoodDiary.Modules.Products.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class ProductHttpMappingsTests {
    [Fact]
    public void SearchProductSuggestionsQuery_MapsSearchAndLimit() {
        SearchProductSuggestionsQuery query = ProductHttpMappings.ToSuggestionsQuery("apple", 7);

        Assert.Equal("apple", query.Search);
        Assert.Equal(7, query.Limit);
    }

    [Fact]
    public void ProductCommands_MapProductAndUserIds() {
        var userId = Guid.NewGuid();
        var productId = Guid.NewGuid();

        DeleteProductCommand deleteCommand = productId.ToDeleteCommand(userId);
        DuplicateProductCommand duplicateCommand = productId.ToDuplicateCommand(userId);

        Assert.Multiple(
            () => Assert.Equal(userId, deleteCommand.UserId),
            () => Assert.Equal(productId, deleteCommand.ProductId),
            () => Assert.Equal(userId, duplicateCommand.UserId),
            () => Assert.Equal(productId, duplicateCommand.ProductId));
    }

    [Fact]
    public void ProductSearchSuggestions_ToHttpResponse_MapsAllFields() {
        var model = new ProductSearchSuggestionModel(
            Source: "usda",
            Name: "Apple",
            Brand: "Farm",
            Category: "Fruit",
            Barcode: "123",
            UsdaFdcId: 456,
            ImageUrl: "https://cdn.example/apple.png",
            CaloriesPer100G: 52,
            ProteinsPer100G: 0.3,
            FatsPer100G: 0.2,
            CarbsPer100G: 14,
            FiberPer100G: 2.4);

        IReadOnlyList<ProductSearchSuggestionHttpResponse> response = new[] { model }.ToHttpResponse();

        ProductSearchSuggestionHttpResponse item = Assert.Single(response);
        Assert.Multiple(
            () => Assert.Equal(model.Source, item.Source),
            () => Assert.Equal(model.Name, item.Name),
            () => Assert.Equal(model.Brand, item.Brand),
            () => Assert.Equal(model.Category, item.Category),
            () => Assert.Equal(model.Barcode, item.Barcode),
            () => Assert.Equal(model.UsdaFdcId, item.UsdaFdcId),
            () => Assert.Equal(model.ImageUrl, item.ImageUrl),
            () => Assert.Equal(model.CaloriesPer100G, item.CaloriesPer100G),
            () => Assert.Equal(model.ProteinsPer100G, item.ProteinsPer100G),
            () => Assert.Equal(model.FatsPer100G, item.FatsPer100G),
            () => Assert.Equal(model.CarbsPer100G, item.CarbsPer100G),
            () => Assert.Equal(model.FiberPer100G, item.FiberPer100G));
    }

    [Fact]
    public void ProductSearchSuggestions_ToHttpResponse_PreservesSourceSpecificFields() {
        IReadOnlyList<ProductSearchSuggestionModel> models = [
            new ProductSearchSuggestionModel(
                "openFoodFacts",
                "Fanta",
                "Coca-Cola",
                "Beverages",
                "5449000054227",
                UsdaFdcId: null,
                "https://example.com/fanta.jpg",
                48,
                0,
                0,
                12,
                0),
            new ProductSearchSuggestionModel(
                "usda",
                "FANTA, SODA, ORANGE",
                Brand: null,
                "Soda",
                Barcode: null,
                539789,
                ImageUrl: null,
                CaloriesPer100G: null,
                ProteinsPer100G: null,
                FatsPer100G: null,
                CarbsPer100G: null,
                FiberPer100G: null),
        ];

        IReadOnlyList<ProductSearchSuggestionHttpResponse> responses = models.ToHttpResponse();

        Assert.Equal(2, responses.Count);
        Assert.Equal("openFoodFacts", responses[0].Source);
        Assert.Equal("5449000054227", responses[0].Barcode);
        Assert.Null(responses[0].UsdaFdcId);
        Assert.Equal("usda", responses[1].Source);
        Assert.Null(responses[1].Barcode);
        Assert.Equal(539789, responses[1].UsdaFdcId);
    }

    [Fact]
    public void GetProductsHttpQuery_PreservesBarcodeLeadingZerosAndOmitsBlankCodes() {
        var userId = Guid.NewGuid();
        Assert.Multiple(
            () => Assert.Equal("00123456", new GetProductsHttpQuery(Barcode: " 00123456 ").ToQuery(userId).Barcode),
            () => Assert.Null(new GetProductsHttpQuery(Barcode: " ").ToQuery(userId).Barcode));
    }

    [Fact]
    public void GetProductsHttpQuery_ToQuery_NormalizesPagingSearchAndProductTypes() {
        var userId = Guid.NewGuid();
        var request = new GetProductsHttpQuery(
            Page: 0,
            Limit: 500,
            Search: "  yogurt  ",
            IncludePublic: true,
            ProductTypes: "Food, food, Drink",
            CaloriesFrom: 0,
            CaloriesTo: -1);

        GetProductsQuery query = request.ToQuery(userId);

        Assert.Multiple(
            () => Assert.Equal(userId, query.UserId),
            () => Assert.Equal(1, query.Page),
            () => Assert.Equal(100, query.Limit),
            () => Assert.Equal("yogurt", query.Search),
            () => Assert.True(query.IncludePublic),
            () => Assert.Equal(["Food", "Drink"], query.ProductTypes),
            () => Assert.Equal(0, query.CaloriesFrom),
            () => Assert.Null(query.CaloriesTo));
    }

    [Fact]
    public void GetProductsHttpQuery_ToQuery_UsesNullSearchAndProductTypesForBlankValues() {
        var request = new GetProductsHttpQuery(
            Page: 2,
            Limit: 20,
            Search: " ",
            IncludePublic: false,
            ProductTypes: " ");

        GetProductsQuery query = request.ToQuery(Guid.NewGuid());

        Assert.Multiple(
            () => Assert.Equal(2, query.Page),
            () => Assert.Equal(20, query.Limit),
            () => Assert.Null(query.Search),
            () => Assert.Null(query.ProductTypes));

        GetProductsQuery delimitersOnly = new GetProductsHttpQuery(ProductTypes: ",,,").ToQuery(Guid.NewGuid());
        Assert.Null(delimitersOnly.ProductTypes);
    }

    [Fact]
    public void GetProductsOverviewHttpQuery_ToQuery_NormalizesLimits() {
        var userId = Guid.NewGuid();
        var request = new GetProductsOverviewHttpQuery(
            Page: -5,
            Limit: 0,
            RecentLimit: 100,
            FavoriteLimit: 0,
            Search: "  bar  ",
            IncludePublic: true,
            ProductTypes: "Custom,Food",
            FavoritesOnly: true,
            RepeatPortionsOnly: true);

        GetProductsOverviewQuery query = request.ToQuery(userId);

        Assert.Multiple(
            () => Assert.Equal(userId, query.UserId),
            () => Assert.Equal(1, query.Page),
            () => Assert.Equal(1, query.Limit),
            () => Assert.Equal("bar", query.Search),
            () => Assert.True(query.IncludePublic),
            () => Assert.Equal(50, query.RecentLimit),
            () => Assert.Equal(0, query.FavoriteLimit),
            () => Assert.True(query.FavoritesOnly),
            () => Assert.True(query.RepeatPortionsOnly),
            () => Assert.Equal(["Custom", "Food"], query.ProductTypes));
    }

    [Fact]
    public void GetRecentProductsHttpQuery_ToQuery_ClampsLimit() {
        var userId = Guid.NewGuid();
        var request = new GetRecentProductsHttpQuery(Limit: 500, IncludePublic: true);

        GetRecentProductsQuery query = request.ToQuery(userId);

        Assert.Multiple(
            () => Assert.Equal(userId, query.UserId),
            () => Assert.Equal(50, query.Limit),
            () => Assert.True(query.IncludePublic));
    }

    [Fact]
    public void ProductId_ToQuery_MapsUserAndProductIds() {
        var userId = Guid.NewGuid();
        var productId = Guid.NewGuid();

        GetProductByIdQuery query = productId.ToQuery(userId);

        Assert.Equal(userId, query.UserId);
        Assert.Equal(productId, query.ProductId);
    }

    [Fact]
    public void CreateProductRequest_ToCommand_MapsAllFields() {
        var userId = Guid.NewGuid();
        var imageAssetId = Guid.NewGuid();
        var request = new CreateProductHttpRequest(
            Barcode: "4601234567890",
            Name: "Greek Yogurt",
            Brand: "MilkCo",
            ProductType: "Packaged",
            Category: "Dairy",
            Description: "High protein yogurt",
            Comment: "Keep cold",
            ImageUrl: "https://cdn.example/yogurt.png",
            ImageAssetId: imageAssetId,
            BaseUnit: "G",
            BaseAmount: 100,
            DefaultPortionAmount: 180,
            CaloriesPerBase: 73,
            ProteinsPerBase: 9.5,
            FatsPerBase: 2.1,
            CarbsPerBase: 3.8,
            FiberPerBase: 0.0,
            AlcoholPerBase: 0.0,
            Visibility: "Private");

        CreateProductCommand command = request.ToCommand(userId);

        Assert.Multiple(
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal(request.Barcode, command.Barcode),
            () => Assert.Equal(request.Name, command.Name),
            () => Assert.Equal(request.Brand, command.Brand),
            () => Assert.Equal(request.ProductType, command.ProductType),
            () => Assert.Equal(request.Category, command.Category),
            () => Assert.Equal(request.Description, command.Description),
            () => Assert.Equal(request.Comment, command.Comment),
            () => Assert.Equal(request.ImageUrl, command.ImageUrl),
            () => Assert.Equal(request.ImageAssetId, command.ImageAssetId),
            () => Assert.Equal(request.BaseUnit, command.BaseUnit),
            () => Assert.Equal(request.BaseAmount, command.BaseAmount),
            () => Assert.Equal(request.DefaultPortionAmount, command.DefaultPortionAmount),
            () => Assert.Equal(request.CaloriesPerBase, command.CaloriesPerBase),
            () => Assert.Equal(request.ProteinsPerBase, command.ProteinsPerBase),
            () => Assert.Equal(request.FatsPerBase, command.FatsPerBase),
            () => Assert.Equal(request.CarbsPerBase, command.CarbsPerBase),
            () => Assert.Equal(request.FiberPerBase, command.FiberPerBase),
            () => Assert.Equal(request.AlcoholPerBase, command.AlcoholPerBase),
            () => Assert.Equal(request.Visibility, command.Visibility));
    }

    [Fact]
    public void UpdateProductRequest_ToCommand_MapsAllFields() {
        var userId = Guid.NewGuid();
        var productId = Guid.NewGuid();
        var imageAssetId = Guid.NewGuid();
        var request = new UpdateProductHttpRequest(
            Barcode: "123456",
            ClearBarcode: true,
            Name: "Updated product",
            Brand: "Updated brand",
            ClearBrand: false,
            ProductType: "Custom",
            Category: "Snacks",
            ClearCategory: true,
            Description: "Updated description",
            ClearDescription: false,
            Comment: "Updated comment",
            ClearComment: true,
            ImageUrl: "https://cdn.example/product.png",
            ClearImageUrl: false,
            ImageAssetId: imageAssetId,
            ClearImageAssetId: true,
            BaseUnit: "Ml",
            BaseAmount: 250,
            DefaultPortionAmount: 330,
            CaloriesPerBase: 120,
            ProteinsPerBase: 4.2,
            FatsPerBase: 3.1,
            CarbsPerBase: 15.4,
            FiberPerBase: 1.3,
            AlcoholPerBase: 0.2,
            Visibility: "Public");

        UpdateProductCommand command = request.ToCommand(userId, productId);

        Assert.Multiple(
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal(productId, command.ProductId),
            () => Assert.Equal(request.Barcode, command.Barcode),
            () => Assert.Equal(request.ClearBarcode, command.ClearBarcode),
            () => Assert.Equal(request.Name, command.Name),
            () => Assert.Equal(request.Brand, command.Brand),
            () => Assert.Equal(request.ClearBrand, command.ClearBrand),
            () => Assert.Equal(request.ProductType, command.ProductType),
            () => Assert.Equal(request.Category, command.Category),
            () => Assert.Equal(request.ClearCategory, command.ClearCategory),
            () => Assert.Equal(request.Description, command.Description),
            () => Assert.Equal(request.ClearDescription, command.ClearDescription),
            () => Assert.Equal(request.Comment, command.Comment),
            () => Assert.Equal(request.ClearComment, command.ClearComment),
            () => Assert.Equal(request.ImageUrl, command.ImageUrl),
            () => Assert.Equal(request.ClearImageUrl, command.ClearImageUrl),
            () => Assert.Equal(request.ImageAssetId, command.ImageAssetId),
            () => Assert.Equal(request.ClearImageAssetId, command.ClearImageAssetId),
            () => Assert.Equal(request.BaseUnit, command.BaseUnit),
            () => Assert.Equal(request.BaseAmount, command.BaseAmount),
            () => Assert.Equal(request.DefaultPortionAmount, command.DefaultPortionAmount),
            () => Assert.Equal(request.CaloriesPerBase, command.CaloriesPerBase),
            () => Assert.Equal(request.ProteinsPerBase, command.ProteinsPerBase),
            () => Assert.Equal(request.FatsPerBase, command.FatsPerBase),
            () => Assert.Equal(request.CarbsPerBase, command.CarbsPerBase),
            () => Assert.Equal(request.FiberPerBase, command.FiberPerBase),
            () => Assert.Equal(request.AlcoholPerBase, command.AlcoholPerBase),
            () => Assert.Equal(request.Visibility, command.Visibility));
    }

    [Fact]
    public void ProductModel_ToHttpResponse_MapsFavoriteFields() {
        var favoriteProductId = Guid.NewGuid();
        var model = new ProductModel(
            Guid.NewGuid(),
            "4601234567890",
            "Greek Yogurt",
            "MilkCo",
            "Food",
            "Dairy",
            "High protein yogurt",
            "Owner note",
            "https://cdn.example/yogurt.png",
            ImageAssetId: null,
            "G",
            100,
            150,
            73,
            9.5,
            2.1,
            3.8,
            0,
            0,
            12,
            "Private",
            DateTime.UtcNow,
            IsOwnedByCurrentUser: true,
            88,
            "green",
            123456,
            IsFavorite: true,
            favoriteProductId) {
            LastPortionAmount = 127.5,
            PreferredPortionAmount = 120,
            Images = [new ProductImageModel(Guid.NewGuid(), "https://example.test/front.jpg"), new ProductImageModel(ImageAssetId: null, "https://example.test/back.jpg")],
        };

        ProductHttpResponse response = model.ToHttpResponse();
        Assert.Equal(model.Images.Select(image => image.ImageAssetId), response.Images.Select(image => image.ImageAssetId));
        Assert.Equal(model.Images.Select(image => image.ImageUrl), response.Images.Select(image => image.ImageUrl), StringComparer.Ordinal);

        Assert.Multiple(
            () => Assert.Equal(model.Id, response.Id),
            () => Assert.True(response.IsFavorite),
            () => Assert.Equal(favoriteProductId, response.FavoriteProductId),
            () => Assert.Equal(127.5, response.LastPortionAmount),
            () => Assert.Equal(120, response.PreferredPortionAmount),
            () => Assert.Equal(model.QualityScore, response.QualityScore),
            () => Assert.Equal(model.QualityGrade, response.QualityGrade));
    }

    [Fact]
    public void ProductOverviewModel_ToHttpResponse_MapsNestedCollections() {
        var product = new ProductModel(
            Guid.NewGuid(),
            Barcode: null,
            "Protein Bar",
            Brand: null,
            "Food",
            Category: null,
            Description: null,
            Comment: null,
            ImageUrl: null,
            ImageAssetId: null,
            "G",
            100,
            60,
            380,
            30,
            10,
            40,
            5,
            0,
            4,
            "Private",
            DateTime.UtcNow,
            IsOwnedByCurrentUser: true,
            64,
            "yellow",
            UsdaFdcId: null,
            IsFavorite: false,
            FavoriteProductId: null);
        var favorite = new FavoriteProductModel(
            Guid.NewGuid(),
            product.Id,
            "My bar",
            DateTime.UtcNow,
            product.Name,
            product.Brand,
            product.Barcode,
            product.Comment,
            product.ImageUrl,
            product.CaloriesPerBase,
            product.ProteinsPerBase,
            product.FatsPerBase,
            product.CarbsPerBase,
            product.FiberPerBase,
            product.AlcoholPerBase,
            product.QualityScore,
            product.QualityGrade,
            product.IsOwnedByCurrentUser,
            product.BaseUnit,
            45,
            product.DefaultPortionAmount);
        var overview = new ProductOverviewModel(
            [product],
            new PagedResponse<ProductModel>([product], 1, 10, 1, 1),
            [favorite],
            1);

        ProductOverviewHttpResponse response = overview.ToHttpResponse();

        Assert.Single(response.RecentItems);
        Assert.Single(response.AllProducts.Data);
        Assert.Single(response.FavoriteItems);
        Assert.Multiple(
            () => Assert.Equal(1, response.FavoriteTotalCount),
            () => Assert.Equal(product.Id, response.AllProducts.Data[0].Id),
            () => Assert.Equal(favorite.Id, response.FavoriteItems[0].Id),
            () => Assert.Equal(favorite.PreferredPortionAmount, response.FavoriteItems[0].PreferredPortionAmount));
    }
}

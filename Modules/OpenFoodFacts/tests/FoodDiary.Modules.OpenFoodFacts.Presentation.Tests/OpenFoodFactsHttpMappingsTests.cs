using FoodDiary.Modules.OpenFoodFacts.Contracts.Queries.SearchProducts;
using FoodDiary.Modules.OpenFoodFacts.Contracts.Models;
using FoodDiary.Modules.OpenFoodFacts.Application.Queries.SearchByBarcode;
using FoodDiary.Modules.OpenFoodFacts.Presentation.Mappings;
using FoodDiary.Modules.OpenFoodFacts.Presentation.Responses;

namespace FoodDiary.Modules.OpenFoodFacts.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class OpenFoodFactsHttpMappingsTests {
    [Fact]
    public void ToQuery_MapsBarcode() {
        SearchByBarcodeQuery query = OpenFoodFactsHttpMappings.ToQuery("4600000000001");

        Assert.Equal("4600000000001", query.Barcode);
    }

    [Fact]
    public void ToHttpResponse_WhenModelIsNull_ReturnsNull() {
        OpenFoodFactsProductModel? model = null;

        OpenFoodFactsProductHttpResponse? response = model.ToHttpResponse();

        Assert.Null(response);
    }

    [Fact]
    public void ToHttpResponse_MapsAllFields() {
        var model = new OpenFoodFactsProductModel(
            "4600000000001",
            "ÐœÐ¾Ð»Ð¾ÐºÐ¾ 3.2%",
            "ÐŸÑ€Ð¾ÑÑ‚Ð¾ÐºÐ²Ð°ÑˆÐ¸Ð½Ð¾",
            "Dairy",
            "https://images.openfoodfacts.org/test.jpg",
            60,
            3.2,
            3.2,
            4.7,
            0);

        OpenFoodFactsProductHttpResponse? response = model.ToHttpResponse();

        Assert.NotNull(response);
        Assert.Multiple(
            () => Assert.Equal("4600000000001", response.Barcode),
            () => Assert.Equal("ÐœÐ¾Ð»Ð¾ÐºÐ¾ 3.2%", response.Name),
            () => Assert.Equal("ÐŸÑ€Ð¾ÑÑ‚Ð¾ÐºÐ²Ð°ÑˆÐ¸Ð½Ð¾", response.Brand),
            () => Assert.Equal("Dairy", response.Category),
            () => Assert.Equal("https://images.openfoodfacts.org/test.jpg", response.ImageUrl),
            () => Assert.Equal(60, response.CaloriesPer100G),
            () => Assert.Equal(3.2, response.ProteinsPer100G),
            () => Assert.Equal(3.2, response.FatsPer100G),
            () => Assert.Equal(4.7, response.CarbsPer100G),
            () => Assert.Equal(0, response.FiberPer100G));
    }

    [Fact]
    public void ToSearchQuery_MapsSearchAndLimit() {
        SearchOpenFoodFactsQuery query = OpenFoodFactsHttpMappings.ToSearchQuery("milk", 15);

        Assert.Equal("milk", query.Search);
        Assert.Equal(15, query.Limit);
    }

    [Fact]
    public void ToListHttpResponse_MapsAllItems() {
        var models = new List<OpenFoodFactsProductModel> {
            new("111", "Product A", "Brand A", Category: null, ImageUrl: null, 100, 5, 3, 15, 1),
            new("222", "Product B", Brand: null, "Cat B", ImageUrl: null,
                CaloriesPer100G: null, ProteinsPer100G: null, FatsPer100G: null, CarbsPer100G: null, FiberPer100G: null),
        };

        IReadOnlyList<OpenFoodFactsProductHttpResponse> responses = models.ToListHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(2, responses.Count),
            () => Assert.Equal("111", responses[0].Barcode),
            () => Assert.Equal("Product A", responses[0].Name),
            () => Assert.Equal("222", responses[1].Barcode),
            () => Assert.Null(responses[1].Brand));
    }

    [Fact]
    public void ToListHttpResponse_WithEmptyList_ReturnsEmpty() {
        var models = new List<OpenFoodFactsProductModel>();

        IReadOnlyList<OpenFoodFactsProductHttpResponse> responses = models.ToListHttpResponse();

        Assert.Empty(responses);
    }

    [Fact]
    public void ToHttpResponse_WithNullOptionalFields_MapsCorrectly() {
        var model = new OpenFoodFactsProductModel(
            "1234567890123",
            "Unknown Product",
            Brand: null, Category: null, ImageUrl: null, CaloriesPer100G: null, ProteinsPer100G: null, FatsPer100G: null, CarbsPer100G: null, FiberPer100G: null);

        OpenFoodFactsProductHttpResponse? response = model.ToHttpResponse();

        Assert.NotNull(response);
        Assert.Multiple(
            () => Assert.Equal("Unknown Product", response.Name),
            () => Assert.Null(response.Brand),
            () => Assert.Null(response.Category),
            () => Assert.Null(response.ImageUrl),
            () => Assert.Null(response.CaloriesPer100G),
            () => Assert.Null(response.ProteinsPer100G));
    }
}

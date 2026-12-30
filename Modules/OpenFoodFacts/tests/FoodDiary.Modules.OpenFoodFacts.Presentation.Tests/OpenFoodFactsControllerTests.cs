using FoodDiary.Presentation.Api.Tests;
using FoodDiary.Modules.OpenFoodFacts.Contracts.Queries.SearchProducts;
using FoodDiary.Results;
using FoodDiary.Modules.OpenFoodFacts.Contracts.Models;
using FoodDiary.Modules.OpenFoodFacts.Application.Queries.SearchByBarcode;
using FoodDiary.Mediator;
using FoodDiary.Modules.OpenFoodFacts.Presentation.Controllers;
using FoodDiary.Modules.OpenFoodFacts.Presentation.Responses;
using FoodDiary.Presentation.Api.Responses;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.OpenFoodFacts.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class OpenFoodFactsControllerTests {
    [Fact]
    public async Task SearchByBarcode_SendsQueryAndReturnsProduct() {
        OpenFoodFactsProductModel product = CreateProduct("4600000000001");
        IRequest<Result<OpenFoodFactsProductModel?>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success<OpenFoodFactsProductModel?>(product), request => sentRequest = request);
        OpenFoodFactsController controller = CreateController(sender);

        IActionResult result = await controller.SearchByBarcode("4600000000001");

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        OpenFoodFactsProductHttpResponse response = Assert.IsType<OpenFoodFactsProductHttpResponse>(ok.Value);
        Assert.Equal("4600000000001", response.Barcode);
        SearchByBarcodeQuery query = Assert.IsType<SearchByBarcodeQuery>(sentRequest);
        Assert.Equal("4600000000001", query.Barcode);
    }

    [Fact]
    public async Task SearchByBarcode_WhenProductMissing_PreservesEmptySuccess() {
        ISender sender = SubstituteSender.Create(Result.Success<OpenFoodFactsProductModel?>(value: null));
        OpenFoodFactsController controller = CreateController(sender);

        IActionResult result = await controller.SearchByBarcode("0000000000000");

        Assert.Null(Assert.IsType<OkObjectResult>(result).Value);
    }

    [Fact]
    public async Task SearchByBarcode_WhenProviderUnavailable_ReturnsBadGateway() {
        var error = new Error("OpenFoodFacts.BarcodeLookupFailed", "Upstream failure", Kind: ErrorKind.ExternalFailure);
        ISender sender = SubstituteSender.Create(Result.Failure<OpenFoodFactsProductModel?>(error));
        OpenFoodFactsController controller = CreateController(sender);

        IActionResult result = await controller.SearchByBarcode("4600000000001");

        ObjectResult failure = Assert.IsType<ObjectResult>(result);
        ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(failure.Value);
        Assert.Multiple(
            () => Assert.Equal(StatusCodes.Status502BadGateway, failure.StatusCode),
            () => Assert.Equal(error.Code, response.Error),
            () => Assert.NotEqual(error.Message, response.Message, StringComparer.Ordinal));
    }

    [Fact]
    public async Task Search_SendsQueryAndReturnsProducts() {
        OpenFoodFactsProductModel product = CreateProduct("111");
        IRequest<Result<IReadOnlyList<OpenFoodFactsProductModel>>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success<IReadOnlyList<OpenFoodFactsProductModel>>([product]), request => sentRequest = request);
        OpenFoodFactsController controller = CreateController(sender);

        IActionResult result = await controller.Search("milk", limit: 15);

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        IReadOnlyList<OpenFoodFactsProductHttpResponse> response = Assert.IsAssignableFrom<IReadOnlyList<OpenFoodFactsProductHttpResponse>>(ok.Value);
        OpenFoodFactsProductHttpResponse item = Assert.Single(response);
        Assert.Equal("111", item.Barcode);
        SearchOpenFoodFactsQuery query = Assert.IsType<SearchOpenFoodFactsQuery>(sentRequest);
        Assert.Equal("milk", query.Search);
        Assert.Equal(15, query.Limit);
    }

    private static OpenFoodFactsController CreateController(ISender sender) =>
        new(sender) {
            ControllerContext = new ControllerContext {
                HttpContext = new DefaultHttpContext(),
            },
        };

    private static OpenFoodFactsProductModel CreateProduct(string barcode) =>
        new(
            barcode,
            "Milk",
            "Brand",
            "Dairy",
            "https://images.openfoodfacts.org/test.jpg",
            CaloriesPer100G: 60,
            ProteinsPer100G: 3.2,
            FatsPer100G: 3.2,
            CarbsPer100G: 4.7,
            FiberPer100G: 0);
}

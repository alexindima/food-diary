using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.OpenFoodFacts.Application.Abstractions.Common;
using FoodDiary.Modules.OpenFoodFacts.Contracts.Models;

namespace FoodDiary.Modules.OpenFoodFacts.Application.Queries.SearchByBarcode;

public sealed class SearchByBarcodeQueryHandler(
    IOpenFoodFactsService openFoodFactsService)
    : IQueryHandler<SearchByBarcodeQuery, Result<OpenFoodFactsProductModel?>> {
    public async Task<Result<OpenFoodFactsProductModel?>> Handle(
        SearchByBarcodeQuery query,
        CancellationToken cancellationToken) {
        OpenFoodFactsBarcodeLookup lookup = await openFoodFactsService.GetByBarcodeAsync(query.Barcode, cancellationToken);
        return lookup.IsAvailable
            ? Result.Success(lookup.Product)
            : Result.Failure<OpenFoodFactsProductModel?>(new Error(
                "OpenFoodFacts.BarcodeLookupFailed",
                "The barcode lookup service is unavailable.",
                Kind: ErrorKind.ExternalFailure));
    }
}

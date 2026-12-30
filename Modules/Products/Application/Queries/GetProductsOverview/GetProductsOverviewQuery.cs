using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Products.Application.Models;
using FoodDiary.Modules.Products.Contracts.Models;

namespace FoodDiary.Modules.Products.Application.Queries.GetProductsOverview;

public sealed record GetProductsOverviewQuery(
    Guid? UserId,
    int Page,
    int Limit,
    string? Search,
    bool IncludePublic,
    int RecentLimit = 10,
    int FavoriteLimit = 10,
    IReadOnlyCollection<string>? ProductTypes = null,
    double? CaloriesFrom = null,
    double? CaloriesTo = null,
    bool? HasImage = null,
    bool FavoritesOnly = false,
    bool RepeatPortionsOnly = false)
    : IQuery<Result<ProductOverviewModel>>, IUserRequest {
    public ProductCatalogLanguage Language { get; init; }
}

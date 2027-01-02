using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Products.Contracts.Common;

public interface IProductOverviewReadService {
    Task<ProductOverviewReadItem?> GetDetailAsync(
        ProductId id, UserId userId, DateTime asOfUtc, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<ProductOverviewReadItem>> GetRecentPortionsAsync(
        UserId userId,
        DateTime asOfUtc,
        int limit,
        CancellationToken cancellationToken = default);

    Task<(IReadOnlyList<ProductOverviewReadItem> Items, int TotalItems)> GetPagedAsync(
        UserId userId,
        bool includePublic,
        int page,
        int limit,
        ProductQueryFilters filters,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyDictionary<ProductId, ProductOverviewReadItem>> GetByIdsWithUsageAsync(
        IEnumerable<ProductId> ids,
        UserId userId,
        bool includePublic = true,
        CancellationToken cancellationToken = default);
}

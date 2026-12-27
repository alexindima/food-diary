using FoodDiary.Modules.Products.Application.Mappings;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Products.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Application.Services;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;

namespace FoodDiary.Modules.Products.Application.Queries.GetRecentProducts;

public sealed class GetRecentProductsQueryHandler(
    RecentProductLoader recentProductLoader,
    ICurrentUserAccessService currentUserAccessService,
    IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetRecentProductsQuery, Result<IReadOnlyList<ProductModel>>> {
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(15), MaximumQueries: 4);

    public async Task<Result<IReadOnlyList<ProductModel>>> Handle(
        GetRecentProductsQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<IReadOnlyList<ProductModel>>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        int recentLimit = Math.Clamp(query.Limit, 1, 50);

        IReadOnlyList<ProductModel> response = await snapshots.ExecuteAsync(SnapshotBudget,
            token => GetRecentAsync(userId, recentLimit, query.IncludePublic, token), cancellationToken);

        return Result.Success(response);
    }

    private async Task<IReadOnlyList<ProductModel>> GetRecentAsync(
        UserId userId,
        int limit,
        bool includePublic,
        CancellationToken cancellationToken = default) {
        IReadOnlyList<ProductOverviewReadItem> items = await recentProductLoader.LoadAsync(
            userId,
            limit,
            includePublic,
            cancellationToken);

        return [.. items.Select(item => item.ToModel())];
    }
}

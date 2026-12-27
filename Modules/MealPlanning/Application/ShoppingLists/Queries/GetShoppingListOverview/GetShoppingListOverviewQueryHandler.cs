using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Mappings;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Queries.GetShoppingListOverview;

public sealed class GetShoppingListOverviewQueryHandler(
    IShoppingListReadModelRepository repository,
    ICurrentUserAccessService currentUserAccessService,
    IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetShoppingListOverviewQuery, Result<ShoppingListOverviewModel>> {
    private const int PageSize = 20;
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(15), MaximumQueries: 2);

    public async Task<Result<ShoppingListOverviewModel>> Handle(GetShoppingListOverviewQuery query, CancellationToken cancellationToken) {
        Result<UserId> user = await CurrentUserAccessResolver.ResolveAsync(query.UserId, currentUserAccessService, cancellationToken);
        if (user.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<ShoppingListOverviewModel>(user);
        }
        ShoppingListOverviewModel overview = await snapshots.ExecuteAsync(SnapshotBudget,
            token => ReadOverviewAsync(user.Value, token), cancellationToken);
        return Result.Success(overview);
    }

    private async Task<ShoppingListOverviewModel> ReadOverviewAsync(UserId userId, CancellationToken cancellationToken) {
        IReadOnlyList<ShoppingListSummaryReadModel> rows = await repository.GetAllSummaryReadModelsAsync(
            userId, cancellationToken, pageSize: PageSize + 1);
        bool hasMore = rows.Count > PageSize;
        ShoppingListModel? selected = null;
        if (rows.Count > 0) {
            var id = new ShoppingListId(rows[0].Id);
            ShoppingListReadModel? detail = await repository.GetReadModelByIdAsync(id, userId, cancellationToken);
            selected = detail?.ToModel();
        }
        var page = new ShoppingListPageModel(rows.Take(PageSize).Select(row => row.ToSummaryModel()).ToList(), hasMore, hasMore ? 2 : null);
        return new ShoppingListOverviewModel(selected, page);
    }
}

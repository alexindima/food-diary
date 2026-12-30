using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Common;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteMeals.Common;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Mappings;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteMeals.Models;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.GetFavoriteMealPage;

public sealed class GetFavoriteMealPageQueryHandler(
    IFavoriteMealQuery queries,
    ICurrentUserAccessService access,
    IFavoriteMealSourceReadService sources,
    IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetFavoriteMealPageQuery, Result<PagedResponse<FavoriteMealModel>>> {
    private static readonly ReadSnapshotBudget Budget = new(TimeSpan.FromSeconds(15), MaximumQueries: 16);

    public async Task<Result<PagedResponse<FavoriteMealModel>>> Handle(GetFavoriteMealPageQuery request, CancellationToken cancellationToken) {
        Result<UserId> user = await CurrentUserAccessResolver.ResolveAsync(request.UserId, access, cancellationToken);
        if (user.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<PagedResponse<FavoriteMealModel>>(user);
        }
        return await snapshots.ExecuteAsync(Budget, token => ReadPageAsync(user.Value, request, token), cancellationToken);
    }

    private async Task<Result<PagedResponse<FavoriteMealModel>>> ReadPageAsync(
        UserId userId, GetFavoriteMealPageQuery request, CancellationToken cancellationToken) {
        (IReadOnlyList<FavoriteMealReadModel> items, int total) = await queries.GetPageReadModelsAsync(
            userId, request.Page, request.Limit, request.Search?.Trim(), cancellationToken);
        MealId[] ids = [.. items.Select(item => new MealId(item.MealId)).Distinct()];
        IReadOnlyDictionary<MealId, string> revisions = await sources.GetRevisionsAsync(userId, ids, cancellationToken);
        if (ids.Any(id => !revisions.ContainsKey(id))) {
            return Result.Failure<PagedResponse<FavoriteMealModel>>(Errors.Validation.Invalid(
                nameof(request.Limit), "Unable to load all favorite meal sources for this page."));
        }
        FavoriteMealModel[] page = [.. items.Select(item => item.ToModel() with {
            MealRevision = revisions[new MealId(item.MealId)],
        })];
        return Result.Success(new PagedResponse<FavoriteMealModel>(page, request.Page, request.Limit,
            (int)Math.Ceiling((double)total / request.Limit), total));
    }
}

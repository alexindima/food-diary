using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteRecipes.Common;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Mappings;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteRecipes.Models;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Queries.GetFavoriteRecipePage;

public sealed class GetFavoriteRecipePageQueryHandler(IFavoriteRecipeQuery queries, ICurrentUserAccessService access, IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetFavoriteRecipePageQuery, Result<PagedResponse<FavoriteRecipeModel>>> {
    public async Task<Result<PagedResponse<FavoriteRecipeModel>>> Handle(GetFavoriteRecipePageQuery request, CancellationToken cancellationToken) {
        Result<UserId> user = await CurrentUserAccessResolver.ResolveAsync(request.UserId, access, cancellationToken);
        if (user.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<PagedResponse<FavoriteRecipeModel>>(user);
        }
        var budget = new ReadSnapshotBudget(TimeSpan.FromSeconds(15), MaximumQueries: 4);
        (IReadOnlyList<FavoriteRecipeReadModel> items, int total) = await snapshots.ExecuteAsync(budget,
            token => queries.GetPageReadModelsAsync(user.Value, request.Page, request.Limit, request.Search?.Trim(), token), cancellationToken);
        return Result.Success(new PagedResponse<FavoriteRecipeModel>(items.Select(item => item.ToModel()).ToArray(), request.Page, request.Limit,
            (int)Math.Ceiling((double)total / request.Limit), total));
    }
}

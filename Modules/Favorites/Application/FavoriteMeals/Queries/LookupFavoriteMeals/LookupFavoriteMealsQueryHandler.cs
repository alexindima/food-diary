using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Queries.ReadMealFavoriteIds;
using FoodDiary.Modules.Favorites.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.LookupFavoriteMeals;

public sealed class LookupFavoriteMealsQueryHandler(ISender sender, ICurrentUserAccessService access)
    : IQueryHandler<LookupFavoriteMealsQuery, Result<IReadOnlyDictionary<Guid, Guid>>> {
    public async Task<Result<IReadOnlyDictionary<Guid, Guid>>> Handle(LookupFavoriteMealsQuery request, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(request.UserId, access, cancellationToken);
        if (owner.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<IReadOnlyDictionary<Guid, Guid>>(owner);
        }

        MealId[] ids = [.. request.MealIds.Distinct().Select(id => new MealId(id))];
        IReadOnlyDictionary<MealId, FavoriteMealId> matches = await sender.Send(
            new ReadMealFavoriteIdsQuery(owner.Value, ids), cancellationToken);
        return Result.Success<IReadOnlyDictionary<Guid, Guid>>(
            ids.Where(matches.ContainsKey).ToDictionary(id => id.Value, id => matches[id].Value));
    }
}

using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.LookupFavoriteMeals;

public sealed record LookupFavoriteMealsQuery(Guid? UserId, IReadOnlyCollection<Guid> MealIds)
    : IQuery<Result<IReadOnlyDictionary<Guid, Guid>>>, IUserRequest;

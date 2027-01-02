using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Queries.LookupFavoriteRecipes;

public sealed record LookupFavoriteRecipesQuery(Guid? UserId, IReadOnlyCollection<Guid> RecipeIds)
    : IQuery<Result<IReadOnlyList<FavoriteRecipeLinkModel>>>, IUserRequest;

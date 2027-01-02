using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteRecipes.Common;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteRecipes.Models;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Mappings;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Queries.LookupFavoriteRecipes;

public sealed class LookupFavoriteRecipesQueryHandler(IFavoriteRecipeQuery queries, ICurrentUserAccessService access)
    : IQueryHandler<LookupFavoriteRecipesQuery, Result<IReadOnlyList<FavoriteRecipeLinkModel>>> {
    public async Task<Result<IReadOnlyList<FavoriteRecipeLinkModel>>> Handle(LookupFavoriteRecipesQuery request, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(request.UserId, access, cancellationToken);
        if (owner.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<IReadOnlyList<FavoriteRecipeLinkModel>>(owner);
        }
        RecipeId[] ids = [.. request.RecipeIds.Distinct().Select(id => new RecipeId(id))];
        IReadOnlyList<FavoriteRecipeLinkReadModel> links = await queries.GetLinksAsync(owner.Value, ids, cancellationToken);
        return Result.Success<IReadOnlyList<FavoriteRecipeLinkModel>>([.. links.Select(link => link.ToModel())]);
    }
}

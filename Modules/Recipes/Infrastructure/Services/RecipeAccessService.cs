using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Recipes.Infrastructure.Services;

public sealed class RecipeAccessService(RecipesDbContext context, Func<CancellationToken, Task> synchronizeTransactionAsync)
    : IRecipeAccessService {
    public async Task<RecipeAccessReadItem?> GetAccessibleByIdAsync(
        RecipeId recipeId,
        UserId userId,
        bool includePublic = true,
        CancellationToken cancellationToken = default) {
        await synchronizeTransactionAsync(cancellationToken);
        return await context.Recipes.AsNoTracking()
            .Where(recipe => recipe.Id == recipeId &&
                (recipe.UserId == userId || (includePublic && recipe.Visibility == Visibility.Public)))
            .Select(recipe => new RecipeAccessReadItem(recipe.Id, recipe.UserId))
            .SingleOrDefaultAsync(cancellationToken);
    }
}

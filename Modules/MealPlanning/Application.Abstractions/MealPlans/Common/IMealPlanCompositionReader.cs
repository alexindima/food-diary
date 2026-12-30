using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;

public interface IMealPlanCompositionReader {
    Task<MealPlanReadModel?> GetActiveReadModelAsync(UserId userId, CancellationToken cancellationToken);

    Task<IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot>> GetCardRecipesAsync(
        IReadOnlyCollection<RecipeId> ids, UserId userId, CancellationToken cancellationToken);

    Task<IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot>> GetVisibleRecipeSummariesAsync(
        IReadOnlyCollection<RecipeId> ids, UserId userId, CancellationToken cancellationToken);

    Task<IReadOnlyDictionary<Guid, MealPlanProductSnapshot>> GetVisibleProductsAsync(
        IReadOnlyCollection<Guid> ids, UserId userId, CancellationToken cancellationToken);

    Task<MealPlanReadModel?> GetReadModelByIdAsync(MealPlanId id, UserId? viewerId, CancellationToken cancellationToken = default);

    Task<IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot>> GetPublicRecipeSummariesAsync(
        IReadOnlyCollection<RecipeId> ids, CancellationToken cancellationToken = default);

    Task<IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot>> GetRecipeSnapshotsAsync(
        IReadOnlyCollection<RecipeId> ids, UserId? viewerId, CancellationToken cancellationToken = default);
}

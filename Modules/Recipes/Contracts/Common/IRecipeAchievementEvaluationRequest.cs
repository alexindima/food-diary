using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Contracts.Common;

public interface IRecipeAchievementEvaluationRequest {
    // Called inside the recipe mutation or idempotent replay transaction.
    Task EnqueueAsync(UserId userId, CancellationToken cancellationToken = default);
}

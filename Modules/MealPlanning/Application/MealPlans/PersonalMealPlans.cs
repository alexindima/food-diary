using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans;

internal static class PersonalMealPlans {
    internal static async Task<MealPlan?> GetOrAdoptAsync(
        IMealPlanWriteRepository repository, MealPlanId sourceId, UserId owner, CancellationToken cancellationToken) {
        MealPlan? saved = await repository.GetPersonalAsync(sourceId, owner, bySource: true, includeDays: true, cancellationToken);
        if (saved is not null) {
            return saved;
        }

        MealPlan? source = await repository.GetCuratedForAdoptionAsync(sourceId, owner, cancellationToken);
        return source is null ? null : await repository.AddAsync(source.Adopt(owner), cancellationToken);
    }
}

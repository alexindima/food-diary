using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans;

internal static class PersonalMealPlans {
    internal static async Task<Result<MealPlan>> GetOrAdoptAsync(
        IMealPlanWriteRepository repository, MealPlanId id, UserId owner, bool allowPersonalId, CancellationToken cancellationToken) {
        MealPlan? saved = allowPersonalId
            ? await repository.GetPersonalAsync(id, owner, bySource: false, includeDays: true, cancellationToken)
            : null;
        saved ??= await repository.GetPersonalAsync(id, owner, bySource: true, includeDays: true, cancellationToken);
        MealPlan? plan = saved ?? await repository.GetCuratedForAdoptionAsync(id, owner, cancellationToken);
        if (plan is null) {
            return Result.Failure<MealPlan>(MealPlanErrors.NotFound(id.Value));
        }

        // Personal drafts preserve free days. Catalog plans and their copies must still cover every day.
        bool personalWeek = saved is { SourcePlanId: null, IsCurated: false, DurationDays: PersonalPlanDraft.Days }
            && saved.UserId == owner;
        if (plan.Days.Count != plan.DurationDays
            || plan.Days.All(IsEmpty)
            || plan.Days.Any(day => (!personalWeek && IsEmpty(day))
                || day.Meals.Any(meal => meal.RecipeSnapshot is null)
                || day.Products.Any(item => item.ProductSnapshot is null))) {
            return Result.Failure<MealPlan>(MealPlanErrors.RecipeUnavailable);
        }

        return Result.Success(saved ?? await repository.AddAsync(plan.Adopt(owner), cancellationToken));
    }

    private static bool IsEmpty(MealPlanDay day) => day.Meals.Count == 0 && day.Products.Count == 0;
}

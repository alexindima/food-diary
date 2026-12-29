using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;

public interface IMealPlanWriteRepository {
    Task<string?> GetActiveScheduleRevisionAsync(UserId owner, CancellationToken cancellationToken);

    Task<MealPlan?> GetPersonalAsync(MealPlanId id, UserId owner, bool bySource, bool includeDays, CancellationToken cancellationToken);

    Task FinishOtherAsync(UserId owner, MealPlanId selected, CancellationToken cancellationToken);

    Task<PersonalPlanDeleteResult> DeletePersonalAsync(
        MealPlanId id, UserId userId, string expectedScheduleRevision, CancellationToken cancellationToken = default);

    Task<MealPlan> AddAsync(MealPlan plan, CancellationToken cancellationToken = default);

    Task<MealPlan?> GetByIdAsync(
        MealPlanId id,
        bool includeDays = false,
        CancellationToken cancellationToken = default);

    Task<MealPlan?> GetCuratedForAdoptionAsync(
        MealPlanId id,
        UserId viewerId,
        CancellationToken cancellationToken = default);
}

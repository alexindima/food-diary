using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Mappings;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetActiveMealPlan;

public sealed class GetActiveMealPlanQueryHandler(
    IMealPlanReadModelRepository repository,
    ICurrentUserAccessService currentUserAccessService,
    IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetActiveMealPlanQuery, Result<MealPlanModel?>> {
    public async Task<Result<MealPlanModel?>> Handle(GetActiveMealPlanQuery request, CancellationToken cancellationToken) {
        Result<UserId> access = await CurrentUserAccessResolver.ResolveAsync(
            request.UserId, currentUserAccessService, cancellationToken);
        if (access.IsFailure) {
            return Result.Failure<MealPlanModel?>(access.Error);
        }
        MealPlanReadModel? plan = await snapshots.ExecuteAsync(
            new ReadSnapshotBudget(TimeSpan.FromSeconds(15), MaximumQueries: 4),
            token => repository.GetActiveReadModelAsync(access.Value, token), cancellationToken);
        return Result.Success(plan?.ToModel());
    }
}

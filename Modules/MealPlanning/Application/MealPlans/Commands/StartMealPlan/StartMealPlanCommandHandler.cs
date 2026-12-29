using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Mappings;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.StartMealPlan;

public sealed class StartMealPlanCommandHandler(
    IMealPlanWriteRepository repository,
    ICurrentUserAccessService currentUserAccessService,
    IMealPlanCatalogTransactionRunner transactionRunner)
    : ICommandHandler<StartMealPlanCommand, Result<MealPlanModel>> {
    public Task<Result<MealPlanModel>> Handle(StartMealPlanCommand request, CancellationToken cancellationToken) =>
        transactionRunner.ExecuteAsync(token => HandleCoreAsync(request, token), cancellationToken);

    private async Task<Result<MealPlanModel>> HandleCoreAsync(StartMealPlanCommand request, CancellationToken cancellationToken) {
        Result<UserId> access = await CurrentUserAccessResolver.ResolveAsync(
            request.UserId, currentUserAccessService, cancellationToken);
        if (access.IsFailure) {
            return Result.Failure<MealPlanModel>(access.Error);
        }
        if (request.PlanId == Guid.Empty) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.InvalidId);
        }
        if (!MealPlanScheduleRevision.IsValidForStart(request.ExpectedScheduleRevision)) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.InvalidScheduleRevision);
        }
        // Check the owner's active schedule before adopting a new copy or clearing another plan.
        string current = await repository.GetActiveScheduleRevisionAsync(access.Value, cancellationToken) ?? MealPlanScheduleRevision.None;
        if (!string.Equals(current, request.ExpectedScheduleRevision, StringComparison.Ordinal)) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.ScheduleConflict);
        }
        var id = new MealPlanId(request.PlanId);
        MealPlan? plan = await repository.GetPersonalAsync(id, access.Value, bySource: false, includeDays: true, cancellationToken)
            ?? await PersonalMealPlans.GetOrAdoptAsync(repository, id, access.Value, cancellationToken);
        if (plan is null) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.NotFound(request.PlanId));
        }
        if (!plan.CanStartOn(request.StartDate)) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.InvalidStartDate);
        }

        await repository.FinishOtherAsync(access.Value, plan.Id, cancellationToken);
        plan.Start(request.StartDate);
        return Result.Success(plan.ToModel());
    }
}

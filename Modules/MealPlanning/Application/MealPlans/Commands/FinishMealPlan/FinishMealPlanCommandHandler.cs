using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Common.Validation;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.FinishMealPlan;

public sealed class FinishMealPlanCommandHandler(
    IMealPlanWriteRepository repository,
    ICurrentUserAccessService currentUserAccessService,
    IMealPlanCatalogTransactionRunner transactionRunner)
    : ICommandHandler<FinishMealPlanCommand, Result> {
    public Task<Result> Handle(FinishMealPlanCommand request, CancellationToken cancellationToken) =>
        transactionRunner.ExecuteAsync(token => HandleCoreAsync(request, token), cancellationToken);

    private async Task<Result> HandleCoreAsync(FinishMealPlanCommand request, CancellationToken cancellationToken) {
        Result<UserId> access = await CurrentUserAccessResolver.ResolveAsync(
            request.UserId, currentUserAccessService, cancellationToken);
        if (access.IsFailure) {
            return Result.Failure(access.Error);
        }
        Result<MealPlanId> planId = RequiredIdParser.ParseMealPlanId(request.PlanId);
        if (planId.IsFailure) {
            return RequiredIdParser.ToFailure(planId);
        }
        if (!MealPlanScheduleRevision.IsValid(request.ExpectedScheduleRevision)) {
            return Result.Failure(MealPlanErrors.InvalidScheduleRevision);
        }
        MealPlan? plan = await repository.GetPersonalAsync(planId.Value, access.Value, bySource: false, includeDays: false, cancellationToken);
        if (plan is null) {
            return Result.Failure(MealPlanErrors.NotFound(request.PlanId));
        }
        string? current = MealPlanScheduleRevision.Compute(plan.Id.Value, plan.StartDate, plan.ModifiedOnUtc);
        if (!string.Equals(current, request.ExpectedScheduleRevision, StringComparison.Ordinal)) {
            return Result.Failure(MealPlanErrors.ScheduleConflict);
        }
        plan.Finish();
        return Result.Success();
    }
}

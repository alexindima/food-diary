using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Common.Validation;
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
        Result<MealPlanId> planId = RequiredIdParser.ParseMealPlanId(request.PlanId);
        if (planId.IsFailure) {
            return RequiredIdParser.ToFailure<MealPlanModel, MealPlanId>(planId);
        }
        if (!MealPlanScheduleRevision.IsValidOrNone(request.ExpectedScheduleRevision)) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.InvalidScheduleRevision);
        }
        // Check the owner's active schedule before adopting a new copy or clearing another plan.
        string current = await repository.GetActiveScheduleRevisionAsync(access.Value, cancellationToken) ?? MealPlanScheduleRevision.None;
        if (!string.Equals(current, request.ExpectedScheduleRevision, StringComparison.Ordinal)) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.ScheduleConflict);
        }
        Result<MealPlan> personal = await PersonalMealPlans.GetOrAdoptAsync(
            repository, planId.Value, access.Value, allowPersonalId: true, cancellationToken);
        if (personal.IsFailure) {
            return Result.Failure<MealPlanModel>(personal.Error);
        }
        MealPlan plan = personal.Value;
        if (!plan.CanStartOn(request.StartDate)) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.InvalidStartDate);
        }

        await repository.FinishOtherAsync(access.Value, plan.Id, cancellationToken);
        plan.Start(request.StartDate);
        return Result.Success(plan.ToModel());
    }
}

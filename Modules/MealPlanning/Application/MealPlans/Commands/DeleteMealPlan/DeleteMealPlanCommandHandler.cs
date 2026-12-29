using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Common.Validation;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.DeleteMealPlan;

public sealed class DeleteMealPlanCommandHandler(
    IMealPlanWriteRepository repository,
    ICurrentUserAccessService currentUserAccessService,
    IMealPlanCatalogTransactionRunner transactionRunner)
    : ICommandHandler<DeleteMealPlanCommand, Result> {
    public Task<Result> Handle(DeleteMealPlanCommand command, CancellationToken cancellationToken) =>
        transactionRunner.ExecuteAsync(token => HandleCoreAsync(command, token), cancellationToken);

    private async Task<Result> HandleCoreAsync(DeleteMealPlanCommand command, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        Result<MealPlanId> planId = RequiredIdParser.Parse(
            command.PlanId, nameof(command.PlanId), "Meal plan ID is required.", value => new MealPlanId(value));
        if (planId.IsFailure) {
            return Result.Failure(MealPlanErrors.InvalidId);
        }

        Result<UserId> access = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId, currentUserAccessService, cancellationToken);
        if (access.IsFailure) {
            return Result.Failure(access.Error);
        }

        if (!MealPlanScheduleRevision.IsValidOrNone(command.ExpectedScheduleRevision)) {
            return Result.Failure(MealPlanErrors.InvalidScheduleRevision);
        }

        PersonalPlanDeleteResult removed = await repository.DeletePersonalAsync(
            planId.Value, access.Value, command.ExpectedScheduleRevision, cancellationToken);
        return removed switch {
            PersonalPlanDeleteResult.Deleted => Result.Success(),
            PersonalPlanDeleteResult.ScheduleConflict => Result.Failure(MealPlanErrors.ScheduleConflict),
            _ => Result.Failure(MealPlanErrors.NotFound(command.PlanId)),
        };
    }
}

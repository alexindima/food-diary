using FoodDiary.Modules.MealPlanning.Application.MealPlans.Mappings;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.MealPlanning.Application.Common.Validation;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;

using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.AdoptMealPlan;

public sealed class AdoptMealPlanCommandHandler(
    IMealPlanWriteRepository mealPlanRepository,
    ICurrentUserAccessService currentUserAccessService,
    IMealPlanCatalogTransactionRunner transactionRunner)
    : ICommandHandler<AdoptMealPlanCommand, Result<MealPlanModel>> {
    public Task<Result<MealPlanModel>> Handle(AdoptMealPlanCommand command, CancellationToken cancellationToken) =>
        command.Operation is null
            ? transactionRunner.ExecuteAsync(token => HandleCoreAsync(command, token), cancellationToken)
            : HandleCoreAsync(command, cancellationToken);

    private async Task<Result<MealPlanModel>> HandleCoreAsync(AdoptMealPlanCommand command, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<MealPlanModel>(userIdResult);
        }

        Result<MealPlanId> planIdResult = RequiredIdParser.Parse(
            command.PlanId,
            nameof(command.PlanId),
            "Meal plan id must not be empty.",
            value => new MealPlanId(value));
        if (planIdResult.IsFailure) {
            return RequiredIdParser.ToFailure<MealPlanModel, MealPlanId>(planIdResult);
        }

        MealPlanId planId = planIdResult.Value;
        MealPlan? sourcePlan = await mealPlanRepository.GetCuratedForAdoptionAsync(
            planId,
            userIdResult.Value,
            cancellationToken);
        if (sourcePlan is null) {
            return Result.Failure<MealPlanModel>(MealPlanErrors.NotFound(command.PlanId));
        }

        MealPlan adoptedPlan = sourcePlan.Adopt(userIdResult.Value);
        await mealPlanRepository.AddAsync(adoptedPlan, cancellationToken);

        return Result.Success(adoptedPlan.ToModel());
    }
}

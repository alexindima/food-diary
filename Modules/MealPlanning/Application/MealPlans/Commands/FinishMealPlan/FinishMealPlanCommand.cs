using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.FinishMealPlan;

public sealed record FinishMealPlanCommand(
    Guid? UserId, Guid PlanId, string? ExpectedScheduleRevision) : ICommand<Result>, IUserRequest;

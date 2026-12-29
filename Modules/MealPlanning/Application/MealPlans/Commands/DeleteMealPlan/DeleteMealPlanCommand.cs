using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.DeleteMealPlan;

public sealed record DeleteMealPlanCommand(
    Guid? UserId, Guid PlanId, string? ExpectedScheduleRevision) : ICommand<Result>, IUserRequest;

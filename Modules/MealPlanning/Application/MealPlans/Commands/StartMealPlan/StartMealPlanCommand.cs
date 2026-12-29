using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.StartMealPlan;

public sealed record StartMealPlanCommand(
    Guid? UserId, Guid PlanId, DateOnly StartDate, string? ExpectedScheduleRevision) : ICommand<Result<MealPlanModel>>, IUserRequest;

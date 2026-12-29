using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetActiveMealPlan;

public sealed record GetActiveMealPlanQuery(Guid? UserId) : IQuery<Result<MealPlanModel?>>, IUserRequest;

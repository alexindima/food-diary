using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Queries.GetPlannedMeals;

public sealed record GetPlannedMealsQuery(Guid? UserId, DateOnly Date, DateOnly? ToDate, int Limit)
    : IQuery<Result<IReadOnlyList<PlannedMealEntry>>>, IUserRequest;

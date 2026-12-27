using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Contracts.Queries.ReadMealNutritionByDay;

// Trusted composition read. The caller authorizes the owner and fills missing dates with zeroes.
public sealed record ReadMealNutritionByDayQuery(UserId UserId, LocalDayIntervals Days)
    : IQuery<Result<IReadOnlyDictionary<DateOnly, MealDayNutrition>>>;

using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadMealNutritionByDay;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Queries.ReadMealNutritionByDay;

public sealed class ReadMealNutritionByDayQueryHandler(IMealNutritionByDayReader reader)
    : IQueryHandler<ReadMealNutritionByDayQuery, Result<IReadOnlyDictionary<DateOnly, MealDayNutrition>>> {
    public Task<Result<IReadOnlyDictionary<DateOnly, MealDayNutrition>>> Handle(
        ReadMealNutritionByDayQuery query, CancellationToken cancellationToken) =>
        reader.GetByDayAsync(query.UserId, query.Days, cancellationToken);
}

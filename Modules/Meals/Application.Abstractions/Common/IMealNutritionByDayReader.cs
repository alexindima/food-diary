using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Abstractions.Common;

public interface IMealNutritionByDayReader {
    Task<Result<IReadOnlyDictionary<DateOnly, MealDayNutrition>>> GetByDayAsync(
        UserId userId, LocalDayIntervals days, CancellationToken cancellationToken);
}

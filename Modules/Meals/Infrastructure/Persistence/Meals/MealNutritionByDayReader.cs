using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Meals.Infrastructure.Persistence.Meals;

public sealed class MealNutritionByDayReader(DbSet<Meal> records, Func<CancellationToken, Task>? synchronizeTransactionAsync = null)
    : IMealNutritionByDayReader {
    public async Task<Result<IReadOnlyDictionary<DateOnly, MealDayNutrition>>> GetByDayAsync(
        UserId userId, LocalDayIntervals days, CancellationToken cancellationToken) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }

        IReadOnlyDictionary<DateOnly, MealDayNutrition> totals = await records.AsNoTracking()
            .Where(meal => meal.UserId == userId && meal.Date >= days.StartUtc && meal.Date < days.EndExclusiveUtc)
            .GroupBy(days.DayKey<Meal>(meal => meal.Date))
            .Select(MealDaySummaryProjection.Totals)
            .ToDictionaryAsync(row => row.Date, row => new MealDayNutrition(
                Math.Round(row.TotalCalories, 2, MidpointRounding.ToEven),
                Math.Round(row.TotalProteins, 2, MidpointRounding.ToEven),
                Math.Round(row.TotalFats, 2, MidpointRounding.ToEven),
                Math.Round(row.TotalCarbs, 2, MidpointRounding.ToEven),
                Math.Round(row.TotalFiber, 2, MidpointRounding.ToEven),
                row.MealCount), cancellationToken);
        return Result.Success(totals);
    }
}

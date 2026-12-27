using System.Linq.Expressions;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Domain.Entities;

namespace FoodDiary.Modules.Meals.Infrastructure.Persistence.Meals;

internal static class MealDaySummaryProjection {
    internal static readonly Expression<Func<IGrouping<DateOnly, Meal>, MealDaySummary>> Totals = group =>
        new MealDaySummary(group.Key, group.Sum(value => value.TotalCalories), group.Count(),
            group.Sum(value => value.TotalProteins), group.Sum(value => value.TotalFats),
            group.Sum(value => value.TotalCarbs), group.Sum(value => value.TotalFiber));
}

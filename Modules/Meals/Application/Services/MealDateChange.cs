using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Domain.Entities;

namespace FoodDiary.Modules.Meals.Application.Services;

internal static class MealDateChange {
    [RequiresTransaction]
    public static async Task ApplyAsync(
        Meal meal, DateTime date, IMealAchievementEvaluationRequest evaluations, CancellationToken cancellationToken) {
        DateTime previous = meal.Date;
        meal.UpdateDate(date);
        // Different instants on the same UTC date can fall on different days in the user's time zone.
        if (meal.Date != previous) {
            await evaluations.EnqueueAsync(meal.UserId, cancellationToken);
        }
    }
}

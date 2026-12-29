using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Domain.Entities;

namespace FoodDiary.Modules.Meals.Application.Services;

internal static class MealDateChange {
    [RequiresTransaction]
    public static async Task ApplyAsync(
        Meal meal, DateTime date, IMealAchievementEvaluationRequest evaluations, IUserLocalDayReader? calendar, CancellationToken cancellationToken) {
        DateTime previous = meal.Date;
        DateOnly? localDate = meal.SourcePlanDate.HasValue && date != previous && calendar is not null
            ? LocalCalendar.DateAt(date, await calendar.GetTimeZoneAsync(meal.UserId, cancellationToken))
            : null;
        meal.UpdateDate(date, localDate);
        // Different instants on the same UTC date can fall on different days in the user's time zone.
        if (meal.Date != previous) {
            await evaluations.EnqueueAsync(meal.UserId, cancellationToken);
        }
    }
}

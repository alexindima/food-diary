using FoodDiary.Application.Contracts.Common.Validation;

namespace FoodDiary.Modules.Meals.Application.Services;

internal static class PlannedMealTime {
    public static DateTime? Resolve(DateOnly date, DateTime now, TimeZoneInfo zone) {
        DateTime local = TimeZoneInfo.ConvertTimeFromUtc(now, zone);
        var selected = date.ToDateTime(TimeOnly.FromDateTime(local));
        // A spring-forward gap on another date can make the current local time impossible.
        if (zone.IsInvalidTime(selected)) {
            selected = date.ToDateTime(new TimeOnly(12, 0));
        }
        if (zone.IsInvalidTime(selected)) {
            return null;
        }
        DateTime instant = DateOnly.FromDateTime(local) == date ? now : TimeZoneInfo.ConvertTimeToUtc(selected, zone);
        return LocalCalendar.DateAt(instant, zone) == date ? instant : null;
    }
}

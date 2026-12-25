using FoodDiary.Application.Contracts.Common.Validation;

namespace FoodDiary.Modules.Gamification.Application.Models;

internal sealed record AchievementDays(IReadOnlyList<DateTime> Dates, DateTime? NextDay) {
    public static TimeZoneInfo ResolveZone(string? zoneId) =>
        LocalCalendar.TryResolve(zoneId, offsetMinutes: null, out TimeZoneInfo zone) ? zone : TimeZoneInfo.Utc;

    // Both readers return distinct local day labels, newest first.
    public static AchievementDays ThroughToday(IReadOnlyList<DateTime> dates, DateTime today) {
        int index = 0;
        while (index < dates.Count && dates[index] > today) {
            index++;
        }
        return index == 0
            ? new AchievementDays(dates, NextDay: null)
            : new AchievementDays([.. dates.Skip(index)], dates[index - 1]);
    }
}

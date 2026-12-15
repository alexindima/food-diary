using FoodDiary.Application.Contracts.Common.Validation;

namespace FoodDiary.Modules.Users.Contracts.Common;

public static class UserCalendar {
    public static DateOnly DateAt(DateTime nowUtc, string? timeZoneId) =>
        LocalCalendar.DateAt(nowUtc, ResolveTimeZone(timeZoneId));

    public static TimeZoneInfo ResolveTimeZone(string? timeZoneId) =>
        LocalCalendar.TryResolve(timeZoneId, offsetMinutes: null, out TimeZoneInfo zone) ? zone : TimeZoneInfo.Utc;
}

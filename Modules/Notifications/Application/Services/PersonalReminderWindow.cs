using System.Globalization;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;

namespace FoodDiary.Modules.Notifications.Application.Services;

internal sealed record PersonalReminderWindow(NotificationIntent Intent, DateTime DueUtc, DateTime FromUtc, DateTime EndExclusiveUtc) {
    private static readonly TimeSpan GracePeriod = TimeSpan.FromMinutes(15);

    public static PersonalReminderWindow? Due(PersonalReminderSchedule schedule, string type, DateTime nowUtc) {
        bool meal = type is NotificationTypes.MealReminder;
        if (meal ? !schedule.MealEnabled : type is not NotificationTypes.WeightReminder || !schedule.WeightEnabled) {
            return null;
        }

        TimeZoneInfo zone = UserCalendar.ResolveTimeZone(schedule.TimeZoneId);
        DateOnly day = LocalCalendar.DateAt(nowUtc, zone);
        int isoDay = day.DayOfWeek == DayOfWeek.Sunday ? 7 : (int)day.DayOfWeek;
        if (!meal && isoDay != schedule.WeightIsoDayOfWeek) {
            return null;
        }

        int minute = meal ? schedule.MealMinuteOfDay : schedule.WeightMinuteOfDay;
        DateTime? changed = meal ? schedule.MealChangedOnUtc : schedule.WeightChangedOnUtc;
        DateTime due = ScheduledInstant(day, zone, minute);
        if (changed > due || nowUtc < due || nowUtc - due >= GracePeriod) {
            return null;
        }

        // Meals are instants, while weight entries encode calendar labels as UTC midnight.
        DateOnly start = meal ? day : day.AddDays(1 - isoDay);
        string reference = start.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        return meal
            ? new PersonalReminderWindow(NotificationIntent.MealReminder(reference), due,
                LocalCalendar.StartOfDayUtc(day, zone), LocalCalendar.StartOfDayUtc(day.AddDays(1), zone))
            : new PersonalReminderWindow(NotificationIntent.WeightReminder(reference), due,
                start.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc), day.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc));
    }

    public Task<bool> IsPendingAsync(
        IPersonalReminderReader reader, PersonalReminderSchedule schedule, DateTime nowUtc, CancellationToken cancellationToken) =>
        Intent.Type is NotificationTypes.MealReminder
            ? reader.IsMealPendingAsync(schedule, FromUtc, EndExclusiveUtc, DueUtc, nowUtc, cancellationToken)
            : reader.IsWeightPendingAsync(schedule, FromUtc, EndExclusiveUtc, cancellationToken);

    private static DateTime ScheduledInstant(DateOnly day, TimeZoneInfo zone, int minute) {
        // A skipped time fires at the first valid minute. A repeated hour fires only at its first occurrence.
        DateTime local = day.ToDateTime(TimeOnly.MinValue).AddMinutes(minute);
        while (zone.IsInvalidTime(local)) {
            local = local.AddMinutes(1);
        }
        TimeSpan offset = zone.IsAmbiguousTime(local) ? zone.GetAmbiguousTimeOffsets(local).Max() : zone.GetUtcOffset(local);
        return new DateTimeOffset(local, offset).UtcDateTime;
    }
}

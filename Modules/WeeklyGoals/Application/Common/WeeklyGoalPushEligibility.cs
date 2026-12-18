using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyGoals.Application.Abstractions.Common;
using FoodDiary.Modules.WeeklyGoals.Domain.Entities;

namespace FoodDiary.Modules.WeeklyGoals.Application.Common;

public sealed class WeeklyGoalPushEligibility(IWeeklyGoalRepository goals) : IWeeklyGoalPushEligibility {
    // Bind the public reference to the schedule without exposing time and offset to push clients.
    // PostgreSQL stores the schedule version at microsecond precision.
    public static string Reference(WeeklyGoal goal, DateOnly date) {
        string occurrence = string.Create(CultureInfo.InvariantCulture,
            $"{goal.Id.Value:N}:{date:yyyyMMdd}:{goal.ReminderScheduleChangedAtUtc.Ticks / TimeSpan.TicksPerMicrosecond}:{goal.ReminderTimeMinutes}:{goal.TimeZoneOffsetMinutes}");
        string fingerprint = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(occurrence)));
        return string.Create(CultureInfo.InvariantCulture, $"{date:yyyyMMdd}:{fingerprint}");
    }

    public async Task<bool> CanDeliverAsync(UserId userId, string? referenceId, DateTime nowUtc, CancellationToken cancellationToken) {
        if (referenceId is not { Length: 73 } || referenceId[8] != ':' ||
            !DateOnly.TryParseExact(referenceId.AsSpan(0, 8), "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out DateOnly date)) {
            // Legacy ID-only references do not identify the scheduled occurrence.
            return false;
        }

        int daysSinceMonday = ((int)date.DayOfWeek + 6) % 7;
        var week = date.AddDays(-daysSinceMonday).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        WeeklyGoal? goal = await goals.GetAsync(userId, week, asTracking: false, cancellationToken);
        return goal?.LastReminderLocalDate == date && goal.GetScheduledReminderDate(nowUtc) == date &&
            string.Equals(referenceId, Reference(goal, date), StringComparison.Ordinal);
    }
}

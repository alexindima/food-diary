using System.Globalization;

namespace FoodDiary.Modules.Notifications.Contracts.Common;

// The occurrence date belongs to the user's local calendar, even if the push is delivered after midnight.
public readonly record struct WeeklyGoalReminderTarget(DateOnly Date) {
    private const int DateLength = 8;
    private const int FingerprintLength = 64;

    public DateOnly WeekStart => Date.AddDays(-(((int)Date.DayOfWeek + 6) % 7));

    public string ToReference(string fingerprint) =>
        string.Create(CultureInfo.InvariantCulture, $"{Date:yyyyMMdd}:{fingerprint}");

    public static WeeklyGoalReminderTarget? Parse(string? reference) {
        if (reference is not { Length: DateLength + 1 + FingerprintLength } ||
            reference[DateLength] != ':' ||
            reference.AsSpan(DateLength + 1).ContainsAnyExcept("0123456789ABCDEF") ||
            !DateOnly.TryParseExact(reference.AsSpan(0, DateLength), "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out DateOnly date)) {
            return null;
        }
        return new WeeklyGoalReminderTarget(date);
    }
}

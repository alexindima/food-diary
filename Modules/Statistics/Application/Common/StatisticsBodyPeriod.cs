using FoodDiary.Application.Contracts.Common.Validation;

namespace FoodDiary.Modules.Statistics.Application.Common;

internal sealed record StatisticsBodyPeriod {
    public DateTime From { get; }
    public DateTime To { get; }

    private StatisticsBodyPeriod(DateTime from, DateTime to) {
        From = from;
        To = to;
    }

    public static StatisticsBodyPeriod? TryResolve(DateOnly? from, DateOnly? to,
        DateTime fallbackFrom, DateTime fallbackTo, string? timeZoneId) {
        if (from.HasValue != to.HasValue || !LocalCalendar.TryResolve(timeZoneId, offsetMinutes: null, out TimeZoneInfo zone)) {
            return null;
        }

        // Body metrics store calendar labels at UTC midnight, even in a non-UTC reporting zone.
        DateOnly Day(DateTime instant) =>
            LocalCalendar.DateAt(UtcDateNormalizer.NormalizeInstantPreservingUnspecifiedAsUtc(instant), zone);
        var first = (from ?? Day(fallbackFrom)).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        var last = (to ?? Day(fallbackTo)).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        return TemporalRangePolicy.IsPeriodWithinLimit(first, last) ? new StatisticsBodyPeriod(first, last) : null;
    }
}

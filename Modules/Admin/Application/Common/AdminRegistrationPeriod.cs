using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Common;

internal sealed record AdminRegistrationPeriod(
    DateOnly From,
    DateOnly To,
    string TimeZoneId,
    DateTime FromUtc,
    DateTime ToUtcExclusive,
    bool IncludesCurrentDay) {
    private const string DefaultTimeZoneId = "Asia/Tbilisi";
    private static readonly DateOnly FirstReportDate = new(1970, 1, 1);

    public static Result<AdminRegistrationPeriod> Resolve(DateOnly? requestedFrom, DateOnly? requestedTo, string? requestedZone, DateTime nowUtc) {
        string timeZoneId = requestedZone?.Trim() ?? DefaultTimeZoneId;
        if (!LocalCalendar.TryResolve(timeZoneId, offsetMinutes: null, out TimeZoneInfo timeZone)) {
            return Result.Failure<AdminRegistrationPeriod>(Errors.Validation.Invalid("timeZoneId", "Provide a valid IANA time zone such as Asia/Tbilisi."));
        }

        DateOnly today = LocalCalendar.DateAt(nowUtc, timeZone);
        DateOnly from = requestedFrom ?? requestedTo ?? today;
        DateOnly to = requestedTo ?? from;
        if (from < FirstReportDate || to < from || to > today || to == DateOnly.MaxValue || to.DayNumber - from.DayNumber >= TemporalRangePolicy.MaxPeriodDays) {
            return Result.Failure<AdminRegistrationPeriod>(Errors.Validation.Invalid("period",
                $"Choose dates from 1970-01-01 through today spanning at most {TemporalRangePolicy.MaxPeriodDays} days."));
        }

        return Result.Success(new AdminRegistrationPeriod(from, to, timeZone.Id, LocalCalendar.StartOfDayUtc(from, timeZone),
            LocalCalendar.StartOfDayUtc(to.AddDays(1), timeZone), to == today));
    }
}

using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminRegistrationStats;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminRegistrationStats;

public sealed class GetAdminRegistrationStatsQueryHandler(IAdminDashboardMetricsReader metrics, TimeProvider clock)
    : IRequestHandler<GetAdminRegistrationStatsQuery, Result<AdminRegistrationStatsModel>> {
    private const string DefaultTimeZoneId = "Asia/Tbilisi";
    private static readonly DateOnly FirstReportDate = new(1970, 1, 1);

    public async Task<Result<AdminRegistrationStatsModel>> Handle(GetAdminRegistrationStatsQuery request, CancellationToken cancellationToken) {
        string timeZoneId = request.TimeZoneId?.Trim() ?? DefaultTimeZoneId;
        if (!LocalCalendar.TryResolve(timeZoneId, offsetMinutes: null, out TimeZoneInfo timeZone)) {
            return Result.Failure<AdminRegistrationStatsModel>(Errors.Validation.Invalid("timeZoneId", "Provide a valid IANA time zone such as Asia/Tbilisi."));
        }

        DateOnly today = LocalCalendar.DateAt(clock.GetUtcNow().UtcDateTime, timeZone);
        DateOnly from = request.From ?? request.To ?? today;
        DateOnly to = request.To ?? from;
        if (from < FirstReportDate || to < from || to > today || to == DateOnly.MaxValue || to.DayNumber - from.DayNumber >= TemporalRangePolicy.MaxPeriodDays) {
            return Result.Failure<AdminRegistrationStatsModel>(Errors.Validation.Invalid("period",
                $"Choose dates from 1970-01-01 through today spanning at most {TemporalRangePolicy.MaxPeriodDays} days."));
        }

        DateTime fromUtc = LocalCalendar.StartOfDayUtc(from, timeZone);
        DateTime toUtcExclusive = LocalCalendar.StartOfDayUtc(to.AddDays(1), timeZone);
        int count = await metrics.CountRegistrationsAsync(fromUtc, toUtcExclusive, cancellationToken);
        return Result.Success(new AdminRegistrationStatsModel(from, to, timeZone.Id, fromUtc, toUtcExclusive, count, to == today));
    }
}

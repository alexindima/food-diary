using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Hydration.Application.Abstractions.Common;
using FoodDiary.Modules.Hydration.Domain.Entities.Tracking;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Hydration.Infrastructure.Persistence;

public sealed class HydrationIntervalReadService(DbSet<HydrationEntry> entries) : IHydrationIntervalReadModelRepository {
    public Task<long> GetTotalAsync(UserId userId, DateTime startUtc, DateTime endExclusiveUtc, CancellationToken cancellationToken = default) {
        if (startUtc.Kind != DateTimeKind.Utc || endExclusiveUtc.Kind != DateTimeKind.Utc || endExclusiveUtc < startUtc) {
            throw new ArgumentException("An ordered UTC interval is required.", nameof(startUtc));
        }
        return entries.AsNoTracking().Where(entry => entry.UserId == userId && entry.Timestamp >= startUtc && entry.Timestamp < endExclusiveUtc)
            .SumAsync(entry => (long)entry.AmountMl, cancellationToken);
    }

    public async Task<IReadOnlyList<(DateOnly Date, int Hour, long TotalMl)>> GetHourlyTotalsAsync(
        UserId userId, DateTime fromUtc, DateTime toUtc, string timeZoneId, CancellationToken cancellationToken) {
        if (fromUtc.Kind != DateTimeKind.Utc || toUtc.Kind != DateTimeKind.Utc || fromUtc > toUtc ||
            !LocalCalendar.TryResolve(timeZoneId, offsetMinutes: null, out TimeZoneInfo zone) ||
            LocalCalendar.DateAt(toUtc, zone).DayNumber - LocalCalendar.DateAt(fromUtc, zone).DayNumber >= TemporalRangePolicy.MaxPeriodDays) {
            throw new ArgumentException("A bounded UTC interval and calendar time zone are required.", nameof(fromUtc));
        }

        // Round an inclusive lower bound up to a representable PostgreSQL timestamp.
        // Truncating it would count a drink just before the requested interval.
        long remainder = fromUtc.Ticks % TimeSpan.TicksPerMicrosecond;
        if (remainder != 0) {
            long delta = TimeSpan.TicksPerMicrosecond - remainder;
            if (delta > toUtc.Ticks - fromUtc.Ticks) {
                return [];
            }
            fromUtc = fromUtc.AddTicks(delta);
        }

        // Group by local hour in the database. The two occurrences of a repeated hour share one band.
        var rows = await entries.AsNoTracking()
            .Where(entry => entry.UserId == userId && entry.Timestamp >= fromUtc && entry.Timestamp <= toUtc)
            .Select(entry => new {
                LocalTime = TimeZoneInfo.ConvertTimeBySystemTimeZoneId(entry.Timestamp, timeZoneId),
                entry.AmountMl,
            })
            .GroupBy(entry => new { entry.LocalTime.Date, entry.LocalTime.Hour })
            .Select(group => new { group.Key.Date, group.Key.Hour, TotalMl = group.Sum(entry => (long)entry.AmountMl) })
            .ToListAsync(cancellationToken);
        return rows.ConvertAll(row => (DateOnly.FromDateTime(row.Date), row.Hour, row.TotalMl));
    }

    public async Task<IReadOnlyDictionary<DateOnly, long>> GetByDayAsync(
        UserId userId, LocalDayIntervals days, CancellationToken cancellationToken) =>
        await entries.AsNoTracking()
            .Where(entry => entry.UserId == userId && entry.Timestamp >= days.StartUtc && entry.Timestamp < days.EndExclusiveUtc)
            .GroupBy(days.DayKey<HydrationEntry>(entry => entry.Timestamp))
            .Select(group => new { Date = group.Key, TotalMl = group.Sum(entry => (long)entry.AmountMl) })
            .ToDictionaryAsync(row => row.Date, row => row.TotalMl, cancellationToken);
}

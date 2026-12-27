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

    public async Task<IReadOnlyDictionary<DateOnly, long>> GetByDayAsync(
        UserId userId, LocalDayIntervals days, CancellationToken cancellationToken) =>
        await entries.AsNoTracking()
            .Where(entry => entry.UserId == userId && entry.Timestamp >= days.StartUtc && entry.Timestamp < days.EndExclusiveUtc)
            .GroupBy(days.DayKey<HydrationEntry>(entry => entry.Timestamp))
            .Select(group => new { Date = group.Key, TotalMl = group.Sum(entry => (long)entry.AmountMl) })
            .ToDictionaryAsync(row => row.Date, row => row.TotalMl, cancellationToken);
}

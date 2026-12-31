using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dashboard.Application.Abstractions.Common;
using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Dashboard;

internal sealed class DashboardPeriodMetricsReadService(ICompositionReadContext context) : IDashboardPeriodMetricsReadService {
    public async Task<(DashboardPeriodMetricsModel Current, DashboardPeriodMetricsModel Previous)> GetAsync(
        UserId userId,
        DateTime previousFrom,
        DateTime currentFrom,
        DateTime currentTo,
        TimeZoneInfo timeZone,
        bool includeWeight,
        bool includeWaist,
        bool includeHydration,
        bool includeFasting,
        CancellationToken cancellationToken) {
        if (!TemporalRangePolicy.IsPeriodWithinLimit(currentFrom, currentTo) ||
            currentFrom - previousFrom != TimeSpan.FromDays(TemporalRangePolicy.GetInclusiveDayCount(currentFrom, currentTo))) {
            throw new ArgumentException("Expected two equal, bounded periods.", nameof(previousFrom));
        }

        // Measurements store calendar labels at UTC midnight. Drinks and fasts store instants.
        DateTime startUtc = LocalCalendar.StartOfDayUtc(DateOnly.FromDateTime(previousFrom), timeZone);
        DateTime splitUtc = LocalCalendar.StartOfDayUtc(DateOnly.FromDateTime(currentFrom), timeZone);
        DateTime endUtc = LocalCalendar.StartOfDayUtc(DateOnly.FromDateTime(currentTo).AddDays(1), timeZone);
        List<Aggregate> weight = includeWeight
            ? await context.WeightEntries.AsNoTracking()
                .Where(entry => entry.UserId == userId && entry.Date >= previousFrom && entry.Date <= currentTo)
                .GroupBy(entry => entry.Date >= currentFrom)
                .Select(group => new Aggregate(group.Key, group.Average(entry => entry.WeightKg), group.Count()))
                .ToListAsync(cancellationToken)
            : [];
        List<Aggregate> waist = includeWaist
            ? await context.WaistEntries.AsNoTracking()
                .Where(entry => entry.UserId == userId && entry.Date >= previousFrom && entry.Date <= currentTo)
                .GroupBy(entry => entry.Date >= currentFrom)
                .Select(group => new Aggregate(group.Key, group.Average(entry => entry.CircumferenceCm), group.Count()))
                .ToListAsync(cancellationToken)
            : [];
        List<Aggregate> hydration = includeHydration
            ? await context.HydrationEntries.AsNoTracking()
                .Where(entry => entry.UserId == userId && entry.Timestamp >= startUtc && entry.Timestamp < endUtc)
                .GroupBy(entry => entry.Timestamp >= splitUtc)
                .Select(group => new Aggregate(group.Key, group.Sum(entry => (double)entry.AmountMl),
                    group.Select(entry => TimeZoneInfo.ConvertTimeBySystemTimeZoneId(entry.Timestamp, timeZone.Id).Date).Distinct().Count()))
                .ToListAsync(cancellationToken)
            : [];
        List<Aggregate> fasting = includeFasting
            ? await context.FastingOccurrences.AsNoTracking()
                .Where(entry => entry.UserId == userId && entry.Status == FastingOccurrenceStatus.Completed &&
                    (entry.Kind == FastingOccurrenceKind.FastingWindow || entry.Kind == FastingOccurrenceKind.FastDay) &&
                    entry.EndedAtUtc >= startUtc && entry.EndedAtUtc < endUtc)
                .GroupBy(entry => entry.EndedAtUtc >= splitUtc)
                .Select(group => new Aggregate(group.Key, group.Average(entry => (entry.EndedAtUtc!.Value - entry.StartedAtUtc).TotalMinutes), group.Count()))
                .ToListAsync(cancellationToken)
            : [];

        return (Build(current: true), Build(current: false));

        DashboardPeriodMetricsModel Build(bool current) => new(
            ToMetric(weight, current),
            ToMetric(waist, current),
            ToMetric(hydration, current, isTotal: true),
            ToMetric(fasting, current));
    }

    private static DashboardPeriodMetricModel? ToMetric(List<Aggregate> groups, bool current, bool isTotal = false) {
        Aggregate? row = groups.Find(entry => entry.Current == current);
        return row is null ? null : new DashboardPeriodMetricModel(isTotal ? row.Value / row.Count : row.Value, row.Count);
    }

    private sealed record Aggregate(bool Current, double Value, int Count);
}

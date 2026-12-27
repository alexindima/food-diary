using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dashboard.Application.Abstractions.Common;
using FoodDiary.Modules.Dashboard.Application.Abstractions.Models;
using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Dashboard;

internal sealed class DashboardBodyReadService(ICompositionReadContext context) : IDashboardBodyReadService {
    public async Task<DashboardBodyReadModel> GetBodyAsync(
        UserId userId,
        DateTime dayStart,
        DateTime dayEndStart,
        DateTime trendStart,
        int trendQuantizationDays,
        bool includeWeight,
        bool includeWaist,
        bool includeHydration,
        CancellationToken cancellationToken = default,
        DashboardCalendarRange? calendar = null) {
        int normalizedTrendQuantizationDays = Math.Clamp(
            trendQuantizationDays <= 0 ? 1 : trendQuantizationDays,
            1,
            TemporalRangePolicy.MaxQuantizationDays);
        DateTime normalizedDayStart = calendar?.Date ?? NormalizeUtcDate(dayStart);
        DateTime normalizedDayEndStart = calendar?.DateTo ?? NormalizeUtcDate(dayEndStart);
        DateTime normalizedTrendStart = calendar?.TrendDateFrom ?? NormalizeUtcDate(trendStart);

        DateTime? analysisStart = includeWeight ? calendar?.AnalysisDateFrom : null;
        DateTime weightStart = analysisStart is { } from && from < normalizedTrendStart ? from : normalizedTrendStart;

        (IReadOnlyList<DashboardWeightPointReadModel> latestWeightEntries, IReadOnlyList<DashboardWeightPointReadModel> weightTrendEntries) =
            includeWeight
                ? await GetWeightDataAsync(userId, normalizedDayEndStart, weightStart, normalizedDayStart,
                    includeEarlierWeight: analysisStart.HasValue && normalizedDayEndStart != normalizedDayStart, cancellationToken)
                : ([], []);
        (IReadOnlyList<DashboardWaistPointReadModel> latestWaistEntries, IReadOnlyList<DashboardWaistPointReadModel> waistTrendEntries) =
            includeWaist
                ? await GetWaistDataAsync(userId, normalizedDayEndStart, normalizedTrendStart, normalizedDayStart, cancellationToken)
                : ([], []);
        List<DashboardHydrationEntryModel> hydrationEntries = includeHydration
            ? await context.HydrationEntries.AsNoTracking()
                .Where(entry => entry.UserId == userId && entry.Timestamp >= dayStart && entry.Timestamp <= dayEndStart)
                .OrderByDescending(entry => entry.Timestamp)
                .ThenByDescending(entry => entry.Id)
                .Take(DashboardHydrationHistoryModel.EntryLimit + 1)
                .Select(entry => new DashboardHydrationEntryModel(entry.Id.Value, entry.Timestamp, entry.AmountMl))
                .ToListAsync(cancellationToken)
            : [];

        int hydrationTotalMl = hydrationEntries.Count > DashboardHydrationHistoryModel.EntryLimit
            ? await GetHydrationTotalAsync(userId, dayStart, dayEndStart, cancellationToken)
            : hydrationEntries.Sum(static entry => entry.AmountMl);

        return new DashboardBodyReadModel(
            latestWeightEntries,
            latestWaistEntries,
            BuildWeightTrend(normalizedTrendStart, normalizedDayStart, normalizedTrendQuantizationDays, weightTrendEntries),
            BuildWaistTrend(normalizedTrendStart, normalizedDayStart, normalizedTrendQuantizationDays, waistTrendEntries),
            hydrationTotalMl,
            includeHydration ? new DashboardHydrationHistoryModel(
                hydrationEntries.Take(DashboardHydrationHistoryModel.EntryLimit).ToList(),
                hydrationEntries.Count > DashboardHydrationHistoryModel.EntryLimit) : null) {
            AnalysisWeights = analysisStart.HasValue
                ? GetAnalysisWeights(weightTrendEntries, latestWeightEntries, normalizedDayStart, analysisStart.Value)
                : null,
        };
    }

    private static IReadOnlyList<DashboardWeightPointReadModel> GetAnalysisWeights(
        IReadOnlyList<DashboardWeightPointReadModel> trend,
        IReadOnlyList<DashboardWeightPointReadModel> latest,
        DateTime day,
        DateTime from) {
        if (trend.Count > 0 && trend[^1].Date >= from) {
            return [.. trend.Where(entry => entry.Date >= from)];
        }

        // A weight outside the analysis window still supplies the profile's current weight.
        DashboardWeightPointReadModel? fallback = trend.Count > 0 ? trend[^1] : latest.FirstOrDefault(entry => entry.Date <= day);
        return fallback is null ? [] : [fallback];
    }

    private async Task<(IReadOnlyList<DashboardWeightPointReadModel> Latest, IReadOnlyList<DashboardWeightPointReadModel> Trend)> GetWeightDataAsync(
        UserId userId,
        DateTime dayEndStart,
        DateTime trendStart,
        DateTime dayStart,
        bool includeEarlierWeight,
        CancellationToken cancellationToken) {
        var latestQuery = context.WeightEntries
            .AsNoTracking()
            .Where(entry => entry.UserId == userId && entry.Date <= dayEndStart)
            .OrderByDescending(entry => entry.Date)
            .ThenByDescending(entry => entry.CreatedOnUtc)
            .Take(2)
            .Select(entry => new { entry.Date, entry.CreatedOnUtc, entry.WeightKg, IsLatest = true });
        var trendQuery = context.WeightEntries
            .AsNoTracking()
            .Where(entry => entry.UserId == userId && entry.Date >= trendStart && entry.Date <= dayStart)
            .Select(entry => new { entry.Date, entry.CreatedOnUtc, entry.WeightKg, IsLatest = false });
        if (includeEarlierWeight) {
            // On a multi-day Dashboard both latest measurements may be after the TDEE anchor.
            trendQuery = trendQuery.Concat(context.WeightEntries
                .AsNoTracking()
                .Where(entry => entry.UserId == userId && entry.Date < trendStart)
                .OrderByDescending(entry => entry.Date)
                .ThenByDescending(entry => entry.CreatedOnUtc)
                .Take(1)
                .Select(entry => new { entry.Date, entry.CreatedOnUtc, entry.WeightKg, IsLatest = false }));
        }

        var entries = await latestQuery
            .Concat(trendQuery)
            .ToListAsync(cancellationToken);
        return (
            [.. entries
                .Where(static entry => entry.IsLatest)
                .OrderByDescending(static entry => entry.Date)
                .ThenByDescending(static entry => entry.CreatedOnUtc)
                .Select(static entry => new DashboardWeightPointReadModel(entry.Date, entry.WeightKg))],
            [.. entries
                .Where(static entry => !entry.IsLatest)
                .OrderBy(static entry => entry.Date)
                .ThenBy(static entry => entry.CreatedOnUtc)
                .Select(static entry => new DashboardWeightPointReadModel(entry.Date, entry.WeightKg))]);
    }

    private async Task<(IReadOnlyList<DashboardWaistPointReadModel> Latest, IReadOnlyList<DashboardWaistPointReadModel> Trend)> GetWaistDataAsync(
        UserId userId,
        DateTime dayEndStart,
        DateTime trendStart,
        DateTime dayStart,
        CancellationToken cancellationToken) {
        var latestQuery = context.WaistEntries
            .AsNoTracking()
            .Where(entry => entry.UserId == userId && entry.Date <= dayEndStart)
            .OrderByDescending(entry => entry.Date)
            .ThenByDescending(entry => entry.CreatedOnUtc)
            .Take(2)
            .Select(entry => new { entry.Date, entry.CreatedOnUtc, entry.CircumferenceCm, IsLatest = true });
        var trendQuery = context.WaistEntries
            .AsNoTracking()
            .Where(entry => entry.UserId == userId && entry.Date >= trendStart && entry.Date <= dayStart)
            .Select(entry => new { entry.Date, entry.CreatedOnUtc, entry.CircumferenceCm, IsLatest = false });

        var entries = await latestQuery
            .Concat(trendQuery)
            .ToListAsync(cancellationToken);
        return (
            [.. entries
                .Where(static entry => entry.IsLatest)
                .OrderByDescending(static entry => entry.Date)
                .ThenByDescending(static entry => entry.CreatedOnUtc)
                .Select(static entry => new DashboardWaistPointReadModel(entry.Date, entry.CircumferenceCm))],
            [.. entries
                .Where(static entry => !entry.IsLatest)
                .OrderBy(static entry => entry.Date)
                .ThenBy(static entry => entry.CreatedOnUtc)
                .Select(static entry => new DashboardWaistPointReadModel(entry.Date, entry.CircumferenceCm))]);
    }

    private async Task<int> GetHydrationTotalAsync(
        UserId userId,
        DateTime dayStart,
        DateTime dayEndStart,
        CancellationToken cancellationToken) {
        return await context.HydrationEntries
            .AsNoTracking()
            .Where(entry => entry.UserId == userId && entry.Timestamp >= dayStart && entry.Timestamp <= dayEndStart)
            .SumAsync(entry => entry.AmountMl, cancellationToken);
    }

    private static IReadOnlyList<DashboardWeightSummaryReadModel> BuildWeightTrend(
        DateTime dateFrom,
        DateTime dateTo,
        int quantizationDays,
        IReadOnlyList<DashboardWeightPointReadModel> entries) =>
        [.. TemporalRangePolicy.BuildDateBuckets(dateFrom, dateTo, quantizationDays)
            .Select(bucket => BuildWeightSummary(bucket.Start, bucket.End, entries))];

    private static IReadOnlyList<DashboardWaistSummaryReadModel> BuildWaistTrend(
        DateTime dateFrom,
        DateTime dateTo,
        int quantizationDays,
        IReadOnlyList<DashboardWaistPointReadModel> entries) =>
        [.. TemporalRangePolicy.BuildDateBuckets(dateFrom, dateTo, quantizationDays)
            .Select(bucket => BuildWaistSummary(bucket.Start, bucket.End, entries))];

    private static DashboardWeightSummaryReadModel BuildWeightSummary(
        DateTime start,
        DateTime end,
        IReadOnlyList<DashboardWeightPointReadModel> entries) {
        DashboardWeightPointReadModel[] bucketEntries = [.. entries.Where(entry => entry.Date >= start && entry.Date <= end)];
        double average = bucketEntries.Length == 0
            ? 0
            : Math.Round(bucketEntries.Average(entry => entry.WeightKg), 2, MidpointRounding.ToEven);
        return new DashboardWeightSummaryReadModel(start, end, average);
    }

    private static DashboardWaistSummaryReadModel BuildWaistSummary(
        DateTime start,
        DateTime end,
        IReadOnlyList<DashboardWaistPointReadModel> entries) {
        DashboardWaistPointReadModel[] bucketEntries = [.. entries.Where(entry => entry.Date >= start && entry.Date <= end)];
        double average = bucketEntries.Length == 0
            ? 0
            : Math.Round(bucketEntries.Average(entry => entry.CircumferenceCm), 2, MidpointRounding.ToEven);
        return new DashboardWaistSummaryReadModel(start, end, average);
    }

    private static DateTime NormalizeUtcDate(DateTime value) {
        DateTime date = value.Kind == DateTimeKind.Local
            ? value.ToUniversalTime().Date
            : value.Date;
        return DateTime.SpecifyKind(date, DateTimeKind.Utc);
    }

}

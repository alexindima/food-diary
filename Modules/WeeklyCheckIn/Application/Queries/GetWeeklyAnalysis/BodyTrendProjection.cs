using FoodDiary.Mediator;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Queries.ReadWaistEntries;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Queries.ReadWeightEntries;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyAnalysis;

internal static class BodyTrendProjection {
    private const int WeekDays = 7;
    private const int WindowDays = 4 * WeekDays;

    public static async Task<AnalysisBodyTrend?> ReadAsync(UserId owner, AnalysisSummary period,
        IUserBodyMetricGoalReader goals, ISender sender, CancellationToken cancellationToken) {
        if (period.LocalEnd.DayNumber < WindowDays - 1) {
            return null;
        }
        // A missing projection means the account or current health consent no longer permits this read.
        BodyMetricGoals? targets = await goals.ReadAtCloseAsync(owner, period.EndUtc, cancellationToken);
        if (targets is null) {
            return null;
        }

        // BodyMetrics stores calendar dates encoded as UTC midnight, not observation instants.
        // Include the last local date touched by the report even when a trial closes mid-day.
        DateOnly start = period.LocalEnd.AddDays(1 - WindowDays);
        var from = start.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        var to = period.LocalEnd.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        IReadOnlyList<WeightEntryModel> weights = await sender.Send(
            new ReadWeightEntriesQuery(owner, from, to, Limit: WindowDays, Descending: false), cancellationToken);
        IReadOnlyList<WaistEntryModel> waists = await sender.Send(
            new ReadWaistEntriesQuery(owner, from, to, Limit: WindowDays, Descending: false), cancellationToken);
        AnalysisBodyMetric? weight = Calculate(start, targets.TargetWeightKg, MeasuredWeightKg.MaxValue,
            weights.Where(row => row.UserId == owner.Value).Select(row => (DateOnly.FromDateTime(row.Date), row.WeightKg)));
        AnalysisBodyMetric? waist = Calculate(start, targets.TargetWaistCm, MeasuredWaistCm.MaxValue,
            waists.Where(row => row.UserId == owner.Value).Select(row => (DateOnly.FromDateTime(row.Date), row.CircumferenceCm)));
        return weight is null && waist is null ? null : new AnalysisBodyTrend(start, period.LocalEnd, weight, waist);
    }

    private static AnalysisBodyMetric? Calculate(DateOnly start, double? target, double maximum,
        IEnumerable<(DateOnly Day, double Value)> entries) {
        (DateOnly Day, double Value)[] samples = [.. entries
            .Where(entry => entry.Day.DayNumber - start.DayNumber is >= 0 and < WindowDays &&
                entry.Value > 0 && entry.Value <= maximum)
            .OrderBy(entry => entry.Day)];
        if (samples.Length == 0) {
            return null;
        }

        // Use actual measurements only. A single measured week has no baseline, even with multiple entries.
        var weeks = samples.GroupBy(entry => (entry.Day.DayNumber - start.DayNumber) / WeekDays)
            .Select(group => new {
                Start = start.AddDays(group.Key * WeekDays),
                Average = Math.Round(group.Average(entry => (decimal)entry.Value), 2, MidpointRounding.AwayFromZero),
                Samples = group.Count(),
            }).ToArray();
        var first = weeks[0];
        var last = weeks[^1];
        double? change = weeks.Length > 1 ? (double)(last.Average - first.Average) : null;
        return new AnalysisBodyMetric(samples[^1].Value, samples[^1].Day, samples.Length,
            first.Start, last.Start, (double)first.Average, (double)last.Average, first.Samples, last.Samples, change,
            target is > 0 && target <= maximum ? target : null);
    }
}

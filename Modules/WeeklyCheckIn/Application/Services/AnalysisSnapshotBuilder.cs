using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Usda.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

public sealed class AnalysisSnapshotBuilder(IAnalysisMealReader meals, IUserDailyGoalsReadService goals,
    IReadSnapshotExecutor snapshots, TimeProvider clock, IWeeklyMicronutrientReader? micronutrients = null) {
    private static readonly ReadSnapshotBudget Budget = new(TimeSpan.FromSeconds(15), MaximumQueries: 12);

    internal Task<AnalysisSnapshot?> ReadAsync(UserId owner, WeeklyAnalysisPeriod period, bool includePrevious,
        CancellationToken cancellationToken) =>
        ReadAsync(owner, period, includePrevious, includeQuality: false, cancellationToken);

    internal Task<AnalysisSnapshot?> ReadAsync(UserId owner, WeeklyAnalysisPeriod period, bool includePrevious,
        bool includeQuality, CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(Budget, token => ReadSnapshotAsync(owner, period, includePrevious, includeQuality, token), cancellationToken);

    // The history query owns the read snapshot. Reuse one meal read for both counters.
    internal async Task<(int? LoggedDays, int? ComparableDays)> ReadTrialProgressAsync(UserId owner, WeeklyAnalysisPeriod period,
        bool compareGoals, CancellationToken cancellationToken) {
        IReadOnlyList<AnalysisMeal>? rows = await meals.ReadAsync(owner, period.StartUtc, period.EndUtc, cancellationToken);
        if (rows is null) {
            return (null, null);
        }
        if (!compareGoals || HasInvalidUnits(rows)) {
            return (rows.Select(row => LocalCalendar.DateAt(row.AtUtc, period.Zone)).Distinct().Count(), null);
        }
        if (rows.Count < 2) {
            return (rows.Count, 0);
        }

        DateOnly[] dates = Dates(period);
        IReadOnlyDictionary<DateOnly, UserDailyGoals> daily = await goals.GetDailyGoalsAsync(owner, dates, cancellationToken);
        AnalysisDay[] days = Build(period, dates, rows, daily);
        return (days.Count(day => day.Meals.Count > 0), AnalysisFacts.BestComparableDays(days));
    }

    private async Task<AnalysisSnapshot?> ReadSnapshotAsync(UserId owner, WeeklyAnalysisPeriod period, bool includePrevious,
        bool includeQuality, CancellationToken token) {
        DateTime cutoff = clock.GetUtcNow().UtcDateTime;
        IReadOnlyList<AnalysisMeal>? current = await meals.ReadAsync(owner, period.StartUtc, period.EndUtc, token);
        if (current is null || HasInvalidUnits(current)) {
            return null;
        }

        WeeklyAnalysisPeriod? prior = includePrevious && current.Count >= 4
            ? WeeklyAnalysisPeriod.Week(period.LocalStart.AddDays(-7), period.Zone.Id)
            : null;
        IReadOnlyList<AnalysisMeal>? earlier = prior is null ? null : await meals.ReadAsync(owner, prior.StartUtc, prior.EndUtc, token);
        // An oversized optional comparison is omitted in full. Never drop individual meals or days.
        DateOnly[] today = Dates(period);
        DateOnly[] before = prior is null || earlier is null ? [] : Dates(prior);
        IReadOnlyDictionary<DateOnly, UserDailyGoals> daily = await goals.GetDailyGoalsAsync(owner, [.. before, .. today], token);
        AnalysisDay[] days = Build(period, today, current, daily);
        var snapshot = new AnalysisSnapshot(cutoff, days, prior is null || earlier is null ? [] : Build(prior, before, earlier, daily));
        if (!includeQuality) {
            return snapshot;
        }

        // Never call a food provider in this transaction or include the previous week's ingredients.
        return snapshot with {
            Micronutrients = micronutrients is not null && days.Count(WeeklyNutrientEvidence.CanCompare) >= 4
                ? await micronutrients.ReadAsync(owner, period.StartUtc, period.EndUtc, period.Zone, token)
                : [],
        };
    }

    private static bool HasInvalidUnits(IReadOnlyList<AnalysisMeal> rows) =>
        rows.Any(row => row.Foods.Any(f => string.IsNullOrWhiteSpace(f.Unit) || !double.IsFinite(f.Amount) || f.Amount <= 0));

    private static DateOnly[] Dates(WeeklyAnalysisPeriod period) {
        DateOnly last = LocalCalendar.DateAt(period.EndUtc.AddTicks(-1), period.Zone);
        return [.. Enumerable.Range(0, last.DayNumber - period.LocalStart.DayNumber + 1).Select(period.LocalStart.AddDays)];
    }

    private static AnalysisDay[] Build(WeeklyAnalysisPeriod period, DateOnly[] dates, IReadOnlyList<AnalysisMeal> rows,
        IReadOnlyDictionary<DateOnly, UserDailyGoals> goals) {
        ILookup<DateOnly, AnalysisMeal> byDate = rows.ToLookup(row => LocalCalendar.DateAt(row.AtUtc, period.Zone));
        var days = new AnalysisDay[dates.Length];
        for (int i = 0; i < dates.Length; i++) {
            DateOnly date = dates[i];
            DateTime start = LocalCalendar.StartOfDayUtc(date, period.Zone);
            DateTime end = LocalCalendar.StartOfDayUtc(date.AddDays(1), period.Zone);
            bool partial = start < period.StartUtc || end > period.EndUtc || start >= end;
            AnalysisEntry[] entries = [.. byDate[date].Select(row => new AnalysisEntry(
                TimeOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(row.AtUtc, period.Zone)), row.Type, row.Totals, row.Foods))];
            AnalysisNutrients? goal = !partial && goals.TryGetValue(date, out UserDailyGoals? target)
                ? Targets(target, date) : null;
            days[i] = new AnalysisDay(i + 1, date, partial, goal, Sum(entries), entries);
        }
        return days;
    }

    // Users has already selected the effective revision and scaled grams for this date.
    private static AnalysisNutrients Targets(UserDailyGoals target, DateOnly date) => new(
        target.CalorieSchedule.GetTargetForDate(date.ToDateTime(TimeOnly.MinValue)),
        target.ProteinTarget, target.FatTarget, target.CarbTarget, target.FiberTarget);

    private static AnalysisNutrients? Sum(AnalysisEntry[] entries) {
        if (entries.Length == 0) {
            return null;
        }
        double? Total(Func<AnalysisNutrients, double?> field) {
            double? value = 0;
            foreach (AnalysisEntry entry in entries) {
                value += field(entry.Totals);
            }
            return value;
        }
        return new AnalysisNutrients(Total(n => n.Calories), Total(n => n.Protein), Total(n => n.Fat),
            Total(n => n.Carbs), Total(n => n.Fiber));
    }
}

using System.Globalization;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

internal static class AnalysisFacts {
    private const int MinimumDays = 4;
    private const int FullDays = 6;
    private const int TopFoods = 8;
    private static readonly Metric[] Metrics = [
        new("kcal", 10, n => n.Calories),
        new("protein_g", 10, n => n.Protein),
        new("fat_g", 15, n => n.Fat),
        new("carbs_g", 15, n => n.Carbs),
        new("fiber_g", 20, n => n.Fiber),
    ];

    public static AnalysisEvidence Calculate(AnalysisSnapshot snapshot) {
        AnalysisDay[] logged = [.. snapshot.Days.Where(d => d.Meals.Count > 0)];
        var facts = new List<AnalysisFact>();
        var coverage = new List<AnalysisMetricCoverage>();
        var comparable = new HashSet<int>();
        foreach (Metric metric in Metrics) {
            Sample[] points = Samples(logged, metric);
            comparable.UnionWith(points.Select(p => p.Day.Number));
            int within = points.Count(p => Math.Abs(p.Actual - p.Target) <= p.Target * metric.Tolerance / 100);
            coverage.Add(new AnalysisMetricCoverage(metric.Name,
                logged.Count(d => d.Recorded is not null && metric.Get(d.Recorded).HasValue),
                points.Length, within, metric.Tolerance));
            if (points.Length >= MinimumDays) {
                CompareGoals(facts, metric, points);
                ComparePrevious(facts, metric, points, snapshot.Previous);
            }
        }

        if (logged.Length >= MinimumDays) {
            AddFoodPatterns(facts, logged);
        }
        // Type counts alone cannot distinguish a pattern from selective logging.
        bool meaningful = facts.Count > 0;
        if (meaningful) {
            AddMealDistribution(facts, logged);
            WeeklyNutrientEvidence.Append(snapshot, facts);
        }
        AnalysisCoverageLevel level = logged.Length switch {
            0 => AnalysisCoverageLevel.Empty,
            < MinimumDays => AnalysisCoverageLevel.InsufficientData,
            _ when !meaningful => AnalysisCoverageLevel.InsufficientData,
            >= FullDays when coverage.Exists(m => m.ComparableDays >= FullDays) => AnalysisCoverageLevel.Full,
            _ => AnalysisCoverageLevel.Limited,
        };
        return new AnalysisEvidence(level, logged.Length, comparable.Count, coverage, facts);
    }

    // A goal comparison needs the same metric across dates. Skip unrelated food and distribution facts for progress.
    public static int BestComparableDays(IReadOnlyList<AnalysisDay> days) =>
        Metrics.Max(metric => Samples(days, metric).Length);

    // Two separately timed observations are a minimum signal, never proof of a complete day.
    private static Sample[] Samples(IEnumerable<AnalysisDay> days, Metric metric) {
        var result = new List<Sample>();
        foreach (AnalysisDay day in days) {
            if (day.Partial || day.Goal is null || day.Recorded is null || day.Meals.Count < 2 ||
                !day.Meals.Any(entry => entry.Time != day.Meals[0].Time)) {
                continue;
            }
            if (metric.Get(day.Recorded) is { } actual && metric.Get(day.Goal) is > 0 and { } target) {
                result.Add(new Sample(day, actual, target));
            }
        }
        return [.. result];
    }

    private static void CompareGoals(List<AnalysisFact> facts, Metric metric, Sample[] points) {
        double recorded = points.Average(p => p.Actual);
        double goal = points.Average(p => p.Target);
        facts.Add(new AnalysisFact(NextId(facts), "daily_goal", "current", Numbers(points), metric.Name,
            Round(recorded), Reference: Round(goal), Difference: Round(recorded - goal)));

        Sample[] weekends = [.. points.Where(p => p.Day.Date.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday)];
        Sample[] weekdays = [.. points.Except(weekends)];
        if (weekends.Length >= 2 && weekdays.Length >= 2) {
            CompareDeviations(facts, metric, "weekend_vs_weekday", "current", weekends, weekdays);
        }
    }

    private static void ComparePrevious(List<AnalysisFact> facts, Metric metric, Sample[] points,
        IReadOnlyList<AnalysisDay> previous) {
        if (previous.Count == 0) {
            return;
        }
        Dictionary<DateOnly, Sample> prior = Samples(previous, metric).ToDictionary(p => p.Day.Date);
        Sample[] matched = [.. points.Where(p => prior.ContainsKey(p.Day.Date.AddDays(-7)))];
        if (matched.Length < MinimumDays) {
            return;
        }
        Sample[] reference = [.. matched.Select(p => prior[p.Day.Date.AddDays(-7)])];
        CompareDeviations(facts, metric, "previous_week", "current_vs_previous", matched, reference);
    }

    // Compare differences from each date's own target, so cycling or a changed goal
    // does not look like a change in adherence. The prior meal list never leaves this service.
    private static void CompareDeviations(List<AnalysisFact> facts, Metric metric, string kind, string period,
        Sample[] current, Sample[] reference) {
        double value = current.Average(p => p.Actual - p.Target);
        double baseline = reference.Average(p => p.Actual - p.Target);
        facts.Add(new AnalysisFact(NextId(facts), kind, period, Numbers(current), metric.Name,
            Round(value), Reference: Round(baseline), Difference: Round(value - baseline), ReferenceDays: Numbers(reference)));
    }

    private static void AddFoodPatterns(List<AnalysisFact> facts, AnalysisDay[] days) {
        var repeats = days.SelectMany(d => d.Meals.SelectMany(m => m.Foods)
                .Select(f => (Name: f.Name.Trim(), d.Number)))
            .GroupBy(f => f.Name, StringComparer.OrdinalIgnoreCase)
            .Select(g => new { Name = g.Key, Days = g.Select(f => f.Number).Distinct().ToArray() })
            .Where(g => g.Days.Length >= 2)
            .OrderByDescending(g => g.Days.Length).ThenBy(g => g.Name, StringComparer.Ordinal)
            .Take(TopFoods);
        foreach (var food in repeats) {
            facts.Add(new AnalysisFact(NextId(facts), "repeated_food", "current", food.Days, "logged_days",
                food.Days.Length, food.Name));
        }
    }

    private static void AddMealDistribution(List<AnalysisFact> facts, AnalysisDay[] days) {
        var groups = days.SelectMany(d => d.Meals.Select(m => new { d.Number, m.Type, m.Totals.Calories }))
            .Where(m => m.Type is not null).GroupBy(m => m.Type, StringComparer.Ordinal).OrderBy(g => g.Key, StringComparer.Ordinal);
        foreach (var group in groups) {
            int[] numbers = [.. group.Select(m => m.Number).Distinct()];
            facts.Add(new AnalysisFact(NextId(facts), "meal_count", "current", numbers, "entries", group.Count(), group.Key));
            if (numbers.Length >= 2 && group.All(m => m.Calories.HasValue)) {
                facts.Add(new AnalysisFact(NextId(facts), "meal_mean", "current", numbers, "kcal",
                    Round(group.Average(m => m.Calories!.Value)), group.Key));
            }
        }
    }

    private static int[] Numbers(Sample[] points) => [.. points.Select(p => p.Day.Number)];
    private static double Round(double value) => Math.Round(value, 2, MidpointRounding.AwayFromZero);
    internal static string NextId(List<AnalysisFact> facts) => "f" + (facts.Count + 1).ToString(CultureInfo.InvariantCulture);
    private sealed record Metric(string Name, double Tolerance, Func<AnalysisNutrients, double?> Get);
    private sealed record Sample(AnalysisDay Day, double Actual, double Target);
}

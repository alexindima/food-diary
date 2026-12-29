using System.Text.RegularExpressions;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

namespace FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;

// A ranking hint refers to an existing daily_goal fact. All amounts belong to whole
// meals. Product labels never provide nutrient estimates or appear in instructions.
internal sealed partial record WeeklyMealPattern(
    WeeklyFact Fact, string Meal, int BelowDays, int NearDays, double Tolerance,
    double BelowAverage, double NearAverage, int ExampleDay, DayOfWeek Weekday,
    double ExampleGrams, string[] Foods, double Score) {
    private const int MinimumGroupSize = 2;
    private const double MinimumShareGap = 0.05;
    private static readonly string[] MealTypes = ["Breakfast", "Lunch", "Dinner", "Snack"];

    public static WeeklyMealPattern[] Find(WeeklyDiary diary) {
        if (diary.Limited) {
            return [];
        }

        var candidates = new List<WeeklyMealPattern>();
        foreach (WeeklyFact fact in diary.Facts) {
            int index = MetricIndex(fact);
            if (index < 0 || WeeklyDiaryContent.GoalCoverage(diary, fact) is not { } coverage) {
                continue;
            }
            foreach (string type in MealTypes) {
                if (Compare(diary, fact, index, type, coverage) is { } pattern) {
                    candidates.Add(pattern);
                }
            }
        }

        // One interpretable example per metric, ranked by separation relative to each
        // day's goal. Use the same meal ordering when the signal is tied.
        return [.. candidates.OrderByDescending(p => p.Score).DistinctBy(p => p.Fact.Metric, StringComparer.Ordinal)];
    }

    // A week with no near-goal comparison can support a small experiment, but only
    // if every comparable day was below its own lower bound for this nutrient.
    public static bool ConsistentlyBelow(WeeklyDiary diary, WeeklyFact fact) {
        int index = MetricIndex(fact);
        if (index < 0 || diary.Limited || WeeklyDiaryContent.GoalCoverage(diary, fact) is not
            { ComparableDays: >= 6, WithinGoalDays: 0 } coverage) {
            return false;
        }
        WeeklyDay[] days = [.. diary.Days.Where(d => fact.Days.Contains(d.Number))];
        return days.Length == coverage.ComparableDays && days.All(day =>
            ReadDay(day, index, coverage) is { } point && point.Goal - point.Actual > point.Tolerance);
    }

    private static int MetricIndex(WeeklyFact fact) => fact.Metric switch { "protein_g" => 1, "fiber_g" => 4, _ => -1 };

    private static (double Goal, double Actual, double Tolerance)? ReadDay(WeeklyDay day, int index, WeeklyMetric coverage) {
        if (day.Partial || day.Target?.ElementAtOrDefault(index) is not double goal || goal <= 0 ||
            day.Recorded?.ElementAtOrDefault(index) is not double actual || actual < 0 ||
            !double.IsFinite(goal) || !double.IsFinite(actual) || coverage.TolerancePercent is not (> 0 and < 100)) {
            return null;
        }
        return (goal, actual, goal * coverage.TolerancePercent / 100);
    }

    private static WeeklyMealPattern? Compare(WeeklyDiary diary, WeeklyFact fact, int index, string type, WeeklyMetric coverage) {
        var below = new List<Sample>();
        var near = new List<Sample>();
        WeeklyDay[] days = [.. diary.Days.Where(d => fact.Days.Contains(d.Number))];
        if (days.Length != fact.Days.Length) {
            return null;
        }

        foreach (WeeklyDay day in days) {
            if (ReadDay(day, index, coverage) is not { } reading) {
                return null;
            }
            (double goal, double actual, double tolerance) = reading;
            if (actual - goal > tolerance) {
                continue;
            }
            // Missing and split meals are ambiguous. Never treat them as zero, combine
            // several entries into a fictitious dish or cherry-pick favourable dates.
            WeeklyMeal[] matches = [.. day.Meals.Where(m => string.Equals(m.Type, type, StringComparison.Ordinal))];
            if (matches.Length != 1 || matches[0].Totals.ElementAtOrDefault(index) is not double grams ||
                !double.IsFinite(grams) || grams < 0 || grams > actual) {
                return null;
            }
            var point = new Sample(day, matches[0], grams, grams / goal);
            (goal - actual > tolerance ? below : near).Add(point);
        }

        if (below.Count < MinimumGroupSize || near.Count < MinimumGroupSize || near.Count != coverage.WithinGoalDays ||
            near.Min(s => s.Grams) <= below.Max(s => s.Grams) || near.Min(s => s.Share) <= below.Max(s => s.Share)) {
            return null;
        }
        double gap = near.Average(s => s.Share) - below.Average(s => s.Share);
        double average = near.Average(s => s.Grams);
        double baseline = below.Average(s => s.Grams);
        if (gap < MinimumShareGap || average - baseline < 1) {
            return null;
        }

        Sample? example = near.Where(s => HasDisplayableFoods(s.Meal))
            .OrderBy(s => Math.Abs(s.Grams - average)).ThenBy(s => s.Day.Number).FirstOrDefault();
        return example is null ? null : new WeeklyMealPattern(fact, type, below.Count, near.Count,
            coverage.TolerancePercent, baseline, average, example.Day.Number, example.Day.Weekday, example.Grams,
            [.. example.Meal.Foods.Select(f => f.Name.Trim()).Distinct(StringComparer.OrdinalIgnoreCase)], gap * below.Count);
    }

    private static bool HasDisplayableFoods(WeeklyMeal meal) =>
        meal.Foods.Count is > 0 and <= 4 && meal.Foods.All(food =>
            food.Name.Length is > 1 and <= 42 && WeeklyDiaryContent.SafeLabel(food.Name) && FoodLabel().IsMatch(food.Name));

    [GeneratedRegex(@"\A[A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё0-9 ,%'-]+\z", RegexOptions.CultureInvariant | RegexOptions.NonBacktracking, 100)]
    private static partial Regex FoodLabel();

    private sealed record Sample(WeeklyDay Day, WeeklyMeal Meal, double Grams, double Share);
}

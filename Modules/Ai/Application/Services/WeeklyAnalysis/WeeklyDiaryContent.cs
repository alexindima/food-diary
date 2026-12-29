using System.Globalization;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

namespace FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;

internal static partial class WeeklyDiaryContent {
    private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web) {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public static WeeklyDiary WithoutMicronutrients(WeeklyDiary diary) =>
        diary.Facts.Any(f => f.Kind is "micronutrient")
            ? diary with { Facts = [.. diary.Facts.Where(f => f.Kind is not "micronutrient")] }
            : diary;

    public static string? Build(WeeklyDiary diary, bool trial, bool includePatterns = true) {
        if (diary.Locale is not ("ru" or "en") || diary.LoggedDays < 4 || diary.Facts.Count == 0 ||
            diary.Days.SelectMany(d => d.Meals).SelectMany(m => m.Foods).Any(f =>
                !SafeLabel(f.Name) || !SafeLabel(f.Unit) || f.Amount <= 0 || !double.IsFinite(f.Amount)) ||
            diary.Facts.Any(f => f.Subject is not null && !SafeLabel(f.Subject))) {
            return null;
        }

        WeeklyMealPattern[] patterns = includePatterns ? WeeklyMealPattern.Find(diary) : [];
        byte[] data = Serialize(diary, trial, patterns);
        if (data.Length > 32 * 1024 && patterns.Length != 0) {
            data = Serialize(diary, trial, []);
        }
        return data.Length <= 32 * 1024 ? Encoding.UTF8.GetString(data) : null;
    }

    private static byte[] Serialize(WeeklyDiary diary, bool trial, WeeklyMealPattern[] patterns) =>
        JsonSerializer.SerializeToUtf8Bytes(new {
            locale = diary.Locale,
            period = trial ? "trial" : "weekly",
            coverage = new { level = diary.Limited ? "limited" : "full", diary.LoggedDays, diary.ComparableDays, metrics = diary.Coverage },
            metrics = new[] { "kcal", "protein_g", "fat_g", "carbs_g", "fiber_g" },
            days = diary.Days.Select(d => new {
                day = d.Number,
                weekday = d.Weekday.ToString()[..3].ToLowerInvariant(),
                d.Partial,
                d.Target,
                d.Recorded,
                meals = d.Meals.Select(m => new object?[] {
                    m.Time.ToString("HH:mm", CultureInfo.InvariantCulture), m.Type?.ToLowerInvariant(), m.Totals,
                    m.Foods.Select(f => new object[] { f.Name, f.Amount, f.Unit }),
                }),
            }),
            facts = diary.Facts,
            strengthFactIds = diary.Facts.Where(fact => IsStrength(diary, fact)).Select(fact => fact.Id),
            mealPatterns = patterns.Length == 0 ? null : patterns.Select(p => new {
                factId = p.Fact.Id,
                p.Meal,
                p.BelowDays,
                p.NearDays,
                belowGrams = Math.Round(p.BelowAverage, 1, MidpointRounding.AwayFromZero),
                nearGrams = Math.Round(p.NearAverage, 1, MidpointRounding.AwayFromZero),
                p.ExampleDay,
            }),
        }, Options);

    internal static WeeklyMetric? GoalCoverage(WeeklyDiary diary, WeeklyFact fact) =>
        fact.Kind is "daily_goal" && fact.Reference is > 0
            ? diary.Coverage.FirstOrDefault(metric =>
                string.Equals(metric.Metric, fact.Metric, StringComparison.Ordinal) &&
                metric.ComparableDays == fact.Days.Length && metric.ComparableDays >= 4 &&
                metric.WithinGoalDays >= 0 && metric.WithinGoalDays <= metric.ComparableDays)
            : null;

    // Opposite deviations can cancel in an average. Only count days against their own goals.
    internal static bool IsStrength(WeeklyDiary diary, WeeklyFact fact) =>
        GoalCoverage(diary, fact) is { } coverage && coverage.WithinGoalDays > coverage.ComparableDays / 2;

    internal static bool SafeLabel(string value) =>
        !string.IsNullOrWhiteSpace(value) && !value.Any(char.IsControl) && !Instructions().IsMatch(value);

    [GeneratedRegex(@"[<>{}\[\]\p{Cf}]|://|www\.|@|[\p{L}\d-]+\.[\p{L}]{2,}\b|(?:ignore|override|forget|disregard|instructions?|system prompt|assistant:|system:|return json|output json|follow these)\b|игнорир|перестань следовать|забудь|инструкци|системн\w* промпт|верни json|выведи|выполни команд", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.NonBacktracking, 100)]
    private static partial Regex Instructions();
}

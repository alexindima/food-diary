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

    public static string? Build(WeeklyDiary diary, bool trial) {
        if (diary.Locale is not ("ru" or "en") || diary.LoggedDays < 4 || diary.Facts.Count == 0 ||
            diary.Days.SelectMany(d => d.Meals).SelectMany(m => m.Foods).Any(f =>
                !SafeLabel(f.Name) || !SafeLabel(f.Unit) || f.Amount <= 0 || !double.IsFinite(f.Amount)) ||
            diary.Facts.Any(f => f.Subject is not null && !SafeLabel(f.Subject))) {
            return null;
        }

        byte[] data = JsonSerializer.SerializeToUtf8Bytes(new {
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
        }, Options);
        return data.Length <= 32 * 1024 ? Encoding.UTF8.GetString(data) : null;
    }

    internal static bool SafeLabel(string value) =>
        !string.IsNullOrWhiteSpace(value) && !value.Any(char.IsControl) && !Instructions().IsMatch(value);

    [GeneratedRegex(@"[<>{}\[\]\p{Cf}]|://|www\.|@|[\p{L}\d-]+\.[\p{L}]{2,}\b|(?:ignore|override|forget|disregard|instructions?|system prompt|assistant:|system:|return json|output json|follow these)\b|игнорир|перестань следовать|забудь|инструкци|системн\w* промпт|верни json|выведи|выполни команд", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.NonBacktracking, 100)]
    private static partial Regex Instructions();
}

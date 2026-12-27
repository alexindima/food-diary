using System.Globalization;
using System.Text.Json;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

namespace FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;

internal sealed class WeeklyReportRenderer(WeeklyDiary diary) {
    private readonly Dictionary<string, WeeklyFact> _facts = diary.Facts.ToDictionary(f => f.Id, StringComparer.Ordinal);
    private readonly bool _ru = diary.Locale is "ru";

    public string? Render(JsonElement root) {
        string id = root.GetProperty("summaryFactId").GetString()!;
        string[] strengths = Ids(root, "strengths");
        string[] observations = Ids(root, "observations");
        string[] selected = [.. strengths, .. observations];
        if (!_facts.TryGetValue(id, out WeeklyFact? main) ||
            selected.Distinct(StringComparer.Ordinal).Count() != selected.Length ||
            !selected.All(_facts.ContainsKey) || !strengths.All(item => Matched(_facts[item]))) {
            return null;
        }

        var recommendations = new List<object>();
        var actions = new HashSet<string>(StringComparer.Ordinal);
        foreach (JsonElement item in root.GetProperty("recommendations").EnumerateArray()) {
            if (!actions.Add(item.GetProperty("action").GetString()!) || Action(item) is not { } advice) {
                return null;
            }
            recommendations.Add(advice);
        }
        object? focus = Action(root.GetProperty("weeklyFocus"));
        return focus is null ? null : JsonSerializer.Serialize(new {
            status = root.GetProperty("status"),
            summary = Describe(main),
            evidenceIds = new[] { id },
            strengths = strengths.Select(Observation),
            observations = observations.Select(Observation),
            recommendations,
            weeklyFocus = focus,
        });
    }

    private static string[] Ids(JsonElement root, string key) =>
        [.. root.GetProperty(key).EnumerateArray().Select(element => element.GetString()!)];

    private static bool Matched(WeeklyFact fact) => fact.Kind is "daily_goal" && fact.Value == fact.Reference;

    private object Observation(string id) => new {
        title = _ru ? "По записям дневника" : "From your diary",
        description = Describe(_facts[id]),
        evidenceIds = new[] { id },
    };

    private object? Action(JsonElement item) {
        string id = item.GetProperty("factId").GetString()!;
        if (!_facts.TryGetValue(id, out WeeklyFact? fact)) {
            return null;
        }
        string? title = item.GetProperty("action").GetString() switch {
            "log" => _ru ? "Записывайте приёмы пищи в течение дня" : "Log meals throughout the day",
            "portions" => _ru ? "Уточняйте размер порций в дневнике" : "Check portion sizes in your entries",
            "compare" when !diary.Limited && fact.Kind is "daily_goal" =>
                _ru ? "Сверяйте записи с целью на каждый день" : "Compare your entries with each day’s goal",
            "variety" when !diary.Limited && fact.Kind is "repeated_food" =>
                _ru ? "Попробуйте другой вариант привычного блюда" : "Try a variation of a familiar meal",
            "maintain" when !diary.Limited && Matched(fact) =>
                _ru ? "Продолжайте отслеживать совпадение с целью" : "Keep tracking how your entries compare with your goal",
            _ => null,
        };
        return title is null ? null : new {
            title,
            description = Describe(fact),
            evidenceIds = new[] { id },
            targetDays = item.TryGetProperty("targetDays", out JsonElement days) && days.ValueKind != JsonValueKind.Null ? days.GetInt32() : (int?)null,
        };
    }

    private string Describe(WeeklyFact fact) {
        string metric = fact.Metric switch {
            "kcal" => _ru ? "Энергия, ккал" : "Energy, kcal",
            "protein_g" => _ru ? "Белки, г" : "Protein, g",
            "fat_g" => _ru ? "Жиры, г" : "Fat, g",
            "carbs_g" => _ru ? "Углеводы, г" : "Carbohydrates, g",
            "fiber_g" => _ru ? "Клетчатка, г" : "Fiber, g",
            _ => string.Empty,
        };
        var culture = CultureInfo.GetCultureInfo(_ru ? "ru" : "en");
        string value = fact.Value.ToString("0.##", culture);
        string? reference = fact.Reference?.ToString("0.##", culture);
        string count = fact.Days.Length.ToString(culture);
        return fact.Kind switch {
            "daily_goal" => _ru
                ? $"{metric}. В среднем по записям за {count} дн. {value} при средней цели {reference}."
                : $"{metric}. Recorded average over {count} days was {value} against an average goal of {reference}.",
            "previous_week" => _ru
                ? $"{metric}. Среднее отклонение от цели за совпадающие дни недели составило {value}, неделей ранее {reference}."
                : $"{metric}. Average difference from daily goals was {value} vs {reference} on matching days last week.",
            "weekend_vs_weekday" => _ru
                ? $"{metric}. Среднее отклонение от цели в выходные составило {value}, в будни {reference}."
                : $"{metric}. Average difference from daily goals was {value} on weekends vs {reference} on weekdays.",
            "repeated_food" => _ru
                ? $"Один и тот же продукт встречался в записях за {count} дн."
                : $"The same food appeared on {count} days.",
            "meal_count" => _ru
                ? $"За {count} дн. отмечено приёмов пищи одного типа — {value}."
                : $"You logged {value} meals of the same type across {count} days.",
            "meal_mean" => _ru
                ? $"Средняя калорийность записей одного типа за {count} дн. составила {value} ккал."
                : $"Entries of the same meal type averaged {value} kcal across {count} days.",
            _ => throw new InvalidOperationException("Unknown weekly fact kind."),
        };
    }
}

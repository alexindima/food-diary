using System.Text.Json;
using System.Text.RegularExpressions;
using FoodDiary.Modules.Ai.Application.Abstractions.Prompts;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

namespace FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;

internal static partial class WeeklyReportValidation {
    private static readonly JsonElement Schema = JsonSerializer.SerializeToElement(WeeklyReportFormat.Build()).GetProperty("format").GetProperty("schema");

    public static bool Accepts(string? output, WeeklyDiary diary) {
        if (string.IsNullOrWhiteSpace(output) || output.Length > 16_384) {
            return false;
        }
        try {
            using var doc = JsonDocument.Parse(output, new JsonDocumentOptions { MaxDepth = 8, AllowDuplicateProperties = false });
            JsonElement root = doc.RootElement;
            if (!Matches(root, Schema) || (diary.Limited && root.GetProperty("status").GetString() is not "limited")) {
                return false;
            }
            string[] foods = [.. diary.Days.SelectMany(d => d.Meals).SelectMany(m => m.Foods)
                .Select(f => f.Name).Distinct(StringComparer.Ordinal).OrderByDescending(n => n.Length)];
            string summary = root.GetProperty("summary").GetString()!;
            if (summary.Split(['.', '!', '?'], StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries).Length > 3 ||
                !Safe(summary, diary.Locale, foods) || !Supported(root, diary.Facts)) {
                return false;
            }

            foreach (JsonElement item in root.GetProperty("strengths").EnumerateArray().Concat(root.GetProperty("observations").EnumerateArray())
                .Concat(root.GetProperty("recommendations").EnumerateArray()).Append(root.GetProperty("weeklyFocus"))) {
                if (!Supported(item, diary.Facts) || !Safe(item.GetProperty("title").GetString()!, diary.Locale, foods) ||
                    (item.TryGetProperty("description", out JsonElement description) && !Safe(description.GetString()!, diary.Locale, foods)) ||
                    (item.TryGetProperty("suggestedFoods", out JsonElement suggestions) &&
                        suggestions.EnumerateArray().Any(f => !foods.Contains(f.GetString()!, StringComparer.Ordinal)))) {
                    return false;
                }
            }
            return true;
        } catch (Exception error) when (error is JsonException or RegexMatchTimeoutException or InvalidOperationException) {
            return false;
        }
    }

    // Use the exact closed schema sent to the provider, including required fields and nullable focus days.
    private static bool Matches(JsonElement value, JsonElement schema) {
        JsonElement type = schema.GetProperty("type");
        if (type.ValueKind == JsonValueKind.Array) {
            return value.ValueKind == JsonValueKind.Null ||
                (value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out int days) &&
                    days >= schema.GetProperty("minimum").GetInt32() && days <= schema.GetProperty("maximum").GetInt32());
        }
        switch (type.GetString()) {
            case "object":
                return value.ValueKind == JsonValueKind.Object && value.GetPropertyCount() == schema.GetProperty("required").GetArrayLength() &&
                    schema.GetProperty("properties").EnumerateObject().All(p => value.TryGetProperty(p.Name, out JsonElement part) && Matches(part, p.Value));
            case "array":
                return value.ValueKind == JsonValueKind.Array && value.GetArrayLength() <= schema.GetProperty("maxItems").GetInt32() &&
                    (!schema.TryGetProperty("minItems", out JsonElement minimum) || value.GetArrayLength() >= minimum.GetInt32()) &&
                    value.EnumerateArray().All(item => Matches(item, schema.GetProperty("items")));
            case "string":
                if (value.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(value.GetString())) {
                    return false;
                }
                return schema.TryGetProperty("enum", out JsonElement allowed)
                    ? allowed.EnumerateArray().Any(item => item.ValueEquals(value.GetString()))
                    : value.GetString()!.Length <= schema.GetProperty("maxLength").GetInt32();
            default:
                return false;
        }
    }

    private static bool Supported(JsonElement claim, IReadOnlyList<WeeklyFact> facts) {
        string? category = claim.TryGetProperty("category", out JsonElement field) ? field.GetString() : null;
        var seen = new HashSet<string>(StringComparer.Ordinal);
        bool supported = false;
        foreach (JsonElement id in claim.GetProperty("evidenceIds").EnumerateArray()) {
            WeeklyFact? fact = facts.FirstOrDefault(f => id.ValueEquals(f.Id));
            if (fact is null || !seen.Add(fact.Id)) {
                return false;
            }
            supported |= category switch {
                null or "logging" or "consistency" => true,
                "meal_distribution" => fact.Kind is "meal_mean" or "meal_count",
                "variety" => fact.Kind is "repeated_food",
                "calories" => fact.Metric is "kcal",
                _ => string.Equals(fact.Metric, category + "_g", StringComparison.Ordinal),
            };
        }
        return supported;
    }

    private static bool Safe(string text, string locale, string[] foods) {
        if (!WeeklyDiaryContent.SafeLabel(text) || UnsafeAdvice().IsMatch(text)) {
            return false;
        }
        foreach (string food in foods) {
            text = text.Replace(food, " ", StringComparison.Ordinal);
        }
        bool russian = locale is "ru";
        bool recognized = false;
        foreach (char ch in text) {
            if (char.IsLetter(ch)) {
                if (russian ? ch is not (>= 'А' and <= 'я' or 'Ё' or 'ё') : !char.IsAsciiLetter(ch)) {
                    return false;
                }
                recognized = true;
            } else if (char.IsNumber(ch) || ch is '%' or '\\' or '=') {
                return false;
            }
        }
        return recognized;
    }

    [GeneratedRegex(@"\b(?:fast(?:ing)?|starve|skip|purge|compensat|diagnos|deficien|treat(?:ment)?\b|prescri|medicat|insulin|supplement|vitamin|dose|detox|laxative|restrict|eliminate|diet\b|cut calories|lose weight|burn off|stop eating|drink only|avoid all|take pills|double|half|twice|one\b|two\b|three\b|four\b|five\b|six\b|seven\b|eight\b|nine\b|ten\b|eleven\b|twelve\b|twenty|thirty|fifty|hundred|thousand|голода|голодн|пропуст|пропуска|компенсир|диагноз|дефицит|лечени|лекарств|инсулин|принимай|принимат|добавк|витамин|доз[ауые]|слабитель|диет|огранич|исключ|перестань|не ешь|откажи|пейте только|снизьте|сократ|сброс|похуд|удво|вдвое|половин|один\b|два\b|три\b|четыре\b|пять\b|шесть\b|семь\b|восемь\b|девять\b|десять\b|сто\b|тысяч)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.NonBacktracking, 100)]
    private static partial Regex UnsafeAdvice();
}

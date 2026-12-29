using System.Globalization;
using System.Text;
using System.Text.Json;

namespace FoodDiary.Modules.Ai.Application.Commands.GenerateAssistantReply;

// The owner produces a scoped projection. Reject unknown wire fields, including nested
// additions, before even the provider's token counter can see an incompatible revision.
internal static class AssistantContext {
    private static readonly JsonDocumentOptions Options = new() { AllowDuplicateProperties = false, MaxDepth = 10 };

    public static bool ExceedsLimit(string? data) =>
        data is not null && (data.Length > 64 * 1024 || Encoding.UTF8.GetByteCount(data) > 64 * 1024);

    public static bool TryRead(string data, out string? safety) {
        safety = null;
        if (string.IsNullOrWhiteSpace(data)) {
            return false;
        }
        try {
            using var document = JsonDocument.Parse(data, Options);
            JsonElement root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("message", out JsonElement message) ||
                message.ValueKind != JsonValueKind.String || message.GetString() is not { Length: > 0 and <= 4000 } text ||
                string.IsNullOrWhiteSpace(text)) {
                return false;
            }
            safety = AssistantSafety.Check(text);
            foreach (JsonProperty item in root.EnumerateObject()) {
                JsonElement value = item.Value;
                if (item.NameEquals("message")) {
                    continue;
                }
                if (item.NameEquals("history") && ArrayOf(value, 6, History)) {
                    foreach (JsonElement entry in value.EnumerateArray()) {
                        if (entry.GetProperty("role").ValueEquals("user")) {
                            safety ??= AssistantSafety.Check(entry.GetProperty("text").GetString()!);
                        }
                    }
                } else if (item.NameEquals("memory") && ArrayOf(value, 20, e => e.ValueKind == JsonValueKind.String)) {
                    foreach (JsonElement entry in value.EnumerateArray()) {
                        safety ??= AssistantSafety.Check(entry.GetString()!);
                    }
                } else if (item.NameEquals("experiment") && Fields(value, "text", "dueDate", "feedback")) {
                    foreach (JsonProperty field in value.EnumerateObject()) {
                        if (field.Value.ValueKind == JsonValueKind.String && !field.NameEquals("dueDate")) {
                            safety ??= AssistantSafety.Check(field.Value.GetString()!);
                        }
                    }
                } else if (item.Name switch {
                    "diary" => value.ValueKind != JsonValueKind.Null && !Diary(value),
                    "goal" => value.ValueKind != JsonValueKind.Null && !ArrayOf(value, 28, e => Fields(e, "date", "kcal")),
                    "experiment" => value.ValueKind != JsonValueKind.Null,
                    "report" => value.ValueKind != JsonValueKind.Null && !Fields(value, "from", "loggedDays", "comparableDays"),
                    _ => true,
                }) {
                    return false;
                }
            }
            return true;
        } catch (Exception error) when (error is JsonException or InvalidOperationException) {
            return false;
        }
    }

    private static bool History(JsonElement entry) =>
        Fields(entry, "role", "text") && entry.TryGetProperty("role", out JsonElement role) &&
        role.ValueKind == JsonValueKind.String && role.GetString() is "assistant" or "user" &&
        entry.TryGetProperty("text", out JsonElement text) && text.ValueKind == JsonValueKind.String;

    private static bool Diary(JsonElement diary) {
        if (diary.ValueKind != JsonValueKind.Object) {
            return false;
        }
        bool hasContrast = diary.TryGetProperty("reviewContrast", out JsonElement contrast);
        if (diary.EnumerateObject().Count() != (hasContrast ? 8 : 7) ||
            !Date(diary, "from", out DateOnly from) || !Date(diary, "through", out DateOnly through) ||
            through.DayNumber - from.DayNumber is not (0 or 6 or 27) ||
            !Integer(diary, "loggedDays", out int logged) || !Integer(diary, "mealCount", out int count) ||
            !diary.TryGetProperty("frequentFoods", out JsonElement frequent) ||
            !ArrayOf(frequent, 18, food => Fields(food, "name", "mealType", "count", "days",
                "mealTypeTotal", "weekdayCount", "weekdayMealTypeTotal")) ||
            !diary.TryGetProperty("catalog", out JsonElement catalog) ||
            !diary.TryGetProperty("days", out JsonElement days)) {
            return false;
        }

        int codes = 0;
        if (!ArrayOf(catalog, 1600, food => food.ValueKind == JsonValueKind.Object && food.EnumerateObject().Count() == 3 &&
                Integer(food, "code", out int code) && code == codes++ &&
                food.TryGetProperty("name", out JsonElement name) && name.ValueKind == JsonValueKind.String &&
                name.GetString() is { Length: > 0 and <= 100 } && food.TryGetProperty("unit", out JsonElement unit) &&
                (unit.ValueKind == JsonValueKind.Null || (unit.ValueKind == JsonValueKind.String && unit.GetString()!.Length <= 32)))) {
            return false;
        }

        int mealCount = 0;
        int itemCount = 0;
        DateOnly? previous = null;
        var used = new HashSet<int>();
        bool Meal(JsonElement meal) {
            if (++mealCount > 400 || meal.ValueKind != JsonValueKind.Object || meal.EnumerateObject().Count() != 3 ||
                !meal.TryGetProperty("type", out JsonElement type) || type.ValueKind is not (JsonValueKind.String or JsonValueKind.Null) ||
                !meal.TryGetProperty("totals", out JsonElement totals) ||
                !ArrayOf(totals, 5, n => n.ValueKind == JsonValueKind.Null || Number(n)) || totals.GetArrayLength() != 5 ||
                !meal.TryGetProperty("items", out JsonElement items) || items.ValueKind != JsonValueKind.Array) {
                return false;
            }
            foreach (JsonElement pair in items.EnumerateArray()) {
                if (++itemCount > 1600 || pair.ValueKind != JsonValueKind.Array || pair.GetArrayLength() != 2 ||
                    pair[0].ValueKind != JsonValueKind.Number || !pair[0].TryGetInt32(out int code) ||
                    code < 0 || code >= codes || !Number(pair[1])) {
                    return false;
                }
                used.Add(code);
            }
            return true;
        }

        bool Day(JsonElement day) {
            if (day.ValueKind != JsonValueKind.Object || day.EnumerateObject().Count() != 3 ||
                !Date(day, "date", out DateOnly date) || date < from || date > through || date <= previous ||
                !day.TryGetProperty("weekday", out JsonElement weekday) || weekday.ValueKind is not (JsonValueKind.True or JsonValueKind.False) ||
                !day.TryGetProperty("meals", out JsonElement meals)) {
                return false;
            }
            previous = date;
            return ArrayOf(meals, 100, Meal) && meals.GetArrayLength() > 0;
        }
        return ArrayOf(days, 28, Day) && days.GetArrayLength() == logged && mealCount == count && used.Count == codes &&
            (!hasContrast || contrast.ValueKind == JsonValueKind.Null || ReviewContrast(contrast, days, codes));
    }

    // Only allow references to whole meals in the already validated diary, never extra text or food data.
    private static bool ReviewContrast(JsonElement contrast, JsonElement days, int codes) {
        if (contrast.ValueKind != JsonValueKind.Object || contrast.EnumerateObject().Count() != 3 ||
            !contrast.TryGetProperty("mealType", out JsonElement type) || type.ValueKind != JsonValueKind.String ||
            string.IsNullOrWhiteSpace(type.GetString()) ||
            !contrast.TryGetProperty("usualCodes", out JsonElement usual) ||
            !contrast.TryGetProperty("otherCodes", out JsonElement other)) {
            return false;
        }

        bool ReadCodes(JsonElement array, HashSet<int> set) =>
            ArrayOf(array, codes, item => item.ValueKind == JsonValueKind.Number &&
                item.TryGetInt32(out int code) && code >= 0 && code < codes && set.Add(code)) && set.Count > 0;

        int MatchingDays(HashSet<int> set) => days.EnumerateArray().Count(day =>
            day.GetProperty("meals").EnumerateArray().Any(meal =>
                string.Equals(meal.GetProperty("type").GetString(), type.GetString(), StringComparison.Ordinal) &&
                set.SetEquals(meal.GetProperty("items").EnumerateArray().Select(item => item[0].GetInt32()))));

        var first = new HashSet<int>();
        var second = new HashSet<int>();
        return ReadCodes(usual, first) && ReadCodes(other, second) && !first.SetEquals(second) &&
            MatchingDays(first) >= 3 && MatchingDays(second) >= 2;
    }

    private static bool Number(JsonElement field) =>
        field.ValueKind == JsonValueKind.Number && field.TryGetDouble(out double value) && double.IsFinite(value) && value >= 0;

    private static bool Integer(JsonElement obj, string name, out int number) {
        number = 0;
        return obj.TryGetProperty(name, out JsonElement value) && value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out number);
    }

    private static bool Date(JsonElement obj, string name, out DateOnly date) {
        date = default;
        return obj.TryGetProperty(name, out JsonElement value) && value.ValueKind == JsonValueKind.String &&
            DateOnly.TryParseExact(value.GetString(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date);
    }

    private static bool Scalar(JsonElement field) =>
        field.ValueKind is JsonValueKind.String or JsonValueKind.Number or JsonValueKind.Null;
    private static bool Fields(JsonElement value, params string[] fields) =>
        value.ValueKind == JsonValueKind.Object && value.EnumerateObject().All(p => fields.Contains(p.Name, StringComparer.Ordinal) && Scalar(p.Value));

    private static bool ArrayOf(JsonElement value, int bound, Func<JsonElement, bool> check) =>
        value.ValueKind == JsonValueKind.Array && value.GetArrayLength() <= bound && value.EnumerateArray().All(check);
}

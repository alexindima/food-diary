using System.Text.Json;
using FoodDiary.Modules.Ai.Application.Abstractions.Prompts;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

namespace FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;

internal static class WeeklyReportValidation {
    private static readonly JsonElement LegacySchema = Schema(WeeklyReportVersion.PreviousSchema);
    private static readonly JsonElement QualitySchema = Schema(WeeklyReportVersion.QualitySchema);

    private static JsonElement Schema(string version) =>
        JsonSerializer.SerializeToElement(WeeklyReportFormat.Build(version)).GetProperty("format").GetProperty("schema");

    public static string? Render(string? output, WeeklyDiary diary, string version = WeeklyReportVersion.PreviousSchema) {
        if (string.IsNullOrWhiteSpace(output) || output.Length > 16_384 || diary.Locale is not ("ru" or "en")) {
            return null;
        }
        try {
            using var doc = JsonDocument.Parse(output, new JsonDocumentOptions { MaxDepth = 8, AllowDuplicateProperties = false });
            JsonElement root = doc.RootElement;
            if (version is not (WeeklyReportVersion.PreviousSchema or WeeklyReportVersion.QualitySchema)) {
                return null;
            }
            bool quality = version is WeeklyReportVersion.QualitySchema;
            if (!Matches(root, quality ? QualitySchema : LegacySchema) || !root.GetProperty("status").ValueEquals(diary.Limited ? "limited" : "complete")) {
                return null;
            }
            var renderer = new WeeklyReportRenderer(diary);
            // Invalid meal references cannot become advice or suppress a valid quantitative review.
            object[]? ideas = quality ? WeeklyQualityAdvice.Render(root.GetProperty("quality"), diary) ?? [] : null;
            return renderer.Render(root, ideas);
        } catch (JsonException) {
            return null;
        }
    }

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
            case "integer":
                return value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out int position) &&
                    position >= schema.GetProperty("minimum").GetInt32() && position <= schema.GetProperty("maximum").GetInt32();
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
}

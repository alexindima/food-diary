using FoodDiary.Modules.AiPromptTemplates.Contracts.Prompts;

namespace FoodDiary.Modules.Ai.Application.Abstractions.Prompts;

public static class WeeklyReportFormat {
    public const string Operation = AiPromptCatalog.WeeklyAnalysis;
    public const string Version = "weekly-v1";
    public const int MaxAttempts = 5;
    public const int MaxInputTokens = 5000;
    public const int MaxOutputTokens = 1000;
    public static IReadOnlyList<string> Categories { get; } = [
        "calories", "protein", "fat", "carbs", "fiber", "variety", "meal_distribution", "consistency", "logging",
    ];

    public static object Build() {
        var evidence = new { type = "array", minItems = 1, maxItems = 8, items = Text(12) };
        var category = new { type = "string", @enum = Categories };
        object item = Closed(new { category, title = Text(100), description = Text(320), evidenceIds = evidence });
        object recommendation = Closed(new {
            category, title = Text(100), description = Text(320), suggestedFoods = ListOf(Text(100)), evidenceIds = evidence,
        });
        object focus = Closed(new {
            category, title = Text(120), targetDays = new { type = new[] { "integer", "null" }, minimum = 1, maximum = 7 },
            evidenceIds = evidence,
        });
        return new {
            format = new {
                type = "json_schema", name = Operation, strict = true,
                schema = Closed(new {
                    status = new { type = "string", @enum = new[] { "complete", "limited" } },
                    summary = Text(480), evidenceIds = evidence, strengths = ListOf(item), observations = ListOf(item),
                    recommendations = ListOf(recommendation), weeklyFocus = focus,
                }),
            },
        };
    }

    private static object Text(int limit) => new { type = "string", minLength = 1, maxLength = limit };
    private static object ListOf(object items) => new { type = "array", maxItems = 3, items };
    private static object Closed(object properties) => new {
        type = "object", properties, additionalProperties = false,
        required = properties.GetType().GetProperties().Select(property => property.Name).ToArray(),
    };
}

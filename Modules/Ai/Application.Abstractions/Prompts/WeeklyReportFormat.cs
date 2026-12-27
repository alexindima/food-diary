using FoodDiary.Modules.AiPromptTemplates.Contracts.Prompts;

namespace FoodDiary.Modules.Ai.Application.Abstractions.Prompts;

public static class WeeklyReportFormat {
    public const string Operation = AiPromptCatalog.WeeklyAnalysis;
    public const string Version = "weekly-v2";
    public const int MaxAttempts = 5;
    public const int MaxInputTokens = 5000;
    public const int MaxOutputTokens = 1000;
    // Only a selection of server facts and actions may cross the provider boundary.
    public static object Build() {
        object fact = Text(12);
        var action = new { type = "string", @enum = new[] { "log", "portions", "compare", "variety", "maintain" } };
        object focus = Closed(new {
            factId = fact,
            action,
            targetDays = new { type = new[] { "integer", "null" }, minimum = 1, maximum = 7 },
        });
        return new {
            format = new {
                type = "json_schema",
                name = Operation,
                strict = true,
                schema = Closed(new {
                    status = new { type = "string", @enum = new[] { "complete", "limited" } },
                    summaryFactId = fact,
                    strengths = ListOf(fact),
                    observations = ListOf(fact),
                    recommendations = ListOf(Closed(new { factId = fact, action })),
                    weeklyFocus = focus,
                }),
            },
        };
    }

    private static object Text(int limit) => new { type = "string", minLength = 1, maxLength = limit };
    private static object ListOf(object items) => new { type = "array", maxItems = 3, items };
    private static object Closed(object properties) => new {
        type = "object",
        properties,
        additionalProperties = false,
        required = properties.GetType().GetProperties().Select(property => property.Name).ToArray(),
    };
}

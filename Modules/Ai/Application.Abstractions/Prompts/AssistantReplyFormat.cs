using FoodDiary.Modules.AiPromptTemplates.Contracts.Prompts;

namespace FoodDiary.Modules.Ai.Application.Abstractions.Prompts;

public static class AssistantReplyFormat {
    public const string Operation = AiPromptCatalog.Assistant;
    public const int MaxText = 4000;
    public const int MaxTitle = 120;
    public const int MaxDetail = 500;
    public const int MaxFollowUp = 180;
    public const int MaxSuggestedReply = 140;
    public const int MaxMemory = 240;
    public const int MaxExperiment = 300;
    public const int MaxServings = 24;
    public const int MaxAmount = 40;
    public const int MaxIngredients = 24;
    public const int MaxSteps = 12;
    public const int MaxMeals = 28;

    public static object Build() {
        var servings = new { type = "integer", minimum = 1, maximum = MaxServings };
        object action = Closed(new {
            kind = new { type = "string", @enum = new[] { "shopping", "recipe", "meal", "plan" } },
            title = Text(MaxTitle),
            description = Text(MaxDetail),
            servings,
            ingredients = ListOf(Closed(new { name = Text(MaxTitle), amount = Text(MaxAmount) }), MaxIngredients),
            steps = ListOf(Text(MaxDetail), MaxSteps),
            meals = ListOf(Closed(new {
                day = new { type = "integer", minimum = 1, maximum = 7 },
                mealType = new { type = "string", @enum = new[] { "Breakfast", "Lunch", "Dinner", "Snack" } },
                title = Text(MaxTitle),
                servings,
            }), MaxMeals),
        });
        return new {
            format = new {
                type = "json_schema",
                name = Operation,
                strict = true,
                schema = Closed(new {
                    askExperience = new {
                        type = "boolean",
                        description = "True for a new personal habit review before hearing their experience, even if they request an experiment. False after their answer, for direct tasks or if they want no questions.",
                    },
                    text = new {
                        type = "string",
                        description = "If askExperience, one short factual observation only. No advice or proposals. Otherwise answer directly. Use plain words and short sentences. Skip recaps, lists of ingredients and obvious conclusions in everyday advice. Put any question in followUp.",
                        minLength = 1,
                        maxLength = MaxText,
                    },
                    // Ground the question in the observation the user will see.
                    followUp = new {
                        type = new[] { "string", "null" },
                        description = "Required when askExperience is true. One short question ending in ? For a recorded meal ask what they noticed at the time, without implying a benefit. Use about eight words. Do not name any foods again. Null once answered or if no clarification is needed or wanted.",
                        minLength = 1,
                        maxLength = MaxFollowUp,
                    },
                    offTopic = new { type = "boolean" },
                    suggestedMemory = Optional(Text(MaxMemory)),
                    suggestedExperiment = Optional(Text(MaxExperiment)),
                    action = Optional(action),
                    suggestedReply = new {
                        type = new[] { "string", "null" },
                        description = "Optional input hint in the user's voice. For askExperience, only a neutral unfinished starter ending in an ellipsis. Otherwise one useful next question ending in a question mark. Null if unnecessary or sensitive.",
                        minLength = 1,
                        maxLength = MaxSuggestedReply,
                    },
                }),
            },
        };
    }

    private static object Optional(object value) => new { anyOf = new[] { value, new { type = "null" } } };
    private static object Text(int limit) => new { type = "string", minLength = 1, maxLength = limit };
    private static object ListOf(object items, int limit) => new { type = "array", maxItems = limit, items };
    private static object Closed(object properties) => new {
        type = "object",
        properties,
        additionalProperties = false,
        required = properties.GetType().GetProperties().Select(property => property.Name).ToArray(),
    };
}

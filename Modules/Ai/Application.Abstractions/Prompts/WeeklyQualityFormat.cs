namespace FoodDiary.Modules.Ai.Application.Abstractions.Prompts;

public static class WeeklyQualityFormat {
    // The model composes meal ideas from existing evidence and concrete foods.
    // No untrusted instructions or ingredient names enter the display text.
    public static object Schema() => new {
        type = "array",
        maxItems = 2,
        items = new {
            type = "object",
            additionalProperties = false,
            required = new[] { "factId", "day", "meal", "food", "method", "additions" },
            properties = new {
                factId = new { type = "string", minLength = 1, maxLength = 12 },
                day = Position(8),
                meal = Position(1000),
                food = Position(1000),
                method = new { type = "string", @enum = new[] { "mix_in", "topping", "side", "less_seasoning" } },
                additions = new {
                    type = "array",
                    minItems = 1,
                    maxItems = 2,
                    items = new {
                        type = "string",
                        @enum = new[] {
                            "frozen_vegetables", "bell_pepper", "broccoli", "spinach", "tomato", "chickpeas",
                            "lentils", "egg", "chicken", "yogurt", "pumpkin_seeds", "berries", "banana", "orange",
                        },
                    },
                },
            },
        },
    };

    private static object Position(int maximum) => new { type = "integer", minimum = 1, maximum };
}

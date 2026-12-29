namespace FoodDiary.Modules.AiPromptTemplates.Contracts.Prompts;

public static partial class AiPromptCatalog {
    public const string WeeklyQualityInstructions = """
        Use quality for one or two practical ways to improve existing meals, even if
        calorie goals were met. Anchor each to a different current fact and meal.
        Pick a non-partial day from fact.days and the one-based meal and food
        positions within it. For repeated_food match its subject exactly. This is
        the only quality option with limited coverage. Otherwise you may also use
        meal_count matching its meal type, daily_goal below reference for protein
        or fiber, or micronutrient below reference (sodium only above reference).
        Choose one or two distinct additions that fit together, complement this
        dish and address the cited nutrient. Prefer familiar, accessible ingredients.
        Avoid ingredients already in that meal. Use less_seasoning only for instant
        noodles, with savory additions. For sodium use only this method. Omit uncertain
        ideas. Return [] if none fit. Never infer deficiency or food restrictions.
        """;
}

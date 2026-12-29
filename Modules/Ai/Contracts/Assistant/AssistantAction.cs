namespace FoodDiary.Modules.Ai.Contracts.Assistant;

public sealed record AssistantAction(
    string Kind,
    string Title,
    string Description,
    int Servings,
    IReadOnlyList<AssistantIngredient> Ingredients,
    IReadOnlyList<string> Steps,
    IReadOnlyList<AssistantPlanMeal> Meals);

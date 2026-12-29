namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

public sealed record AssistantActionHttpResponse(
    string Kind,
    string Title,
    string Description,
    int Servings,
    IReadOnlyList<AssistantIngredientHttpResponse> Ingredients,
    IReadOnlyList<string> Steps,
    IReadOnlyList<AssistantPlanMealHttpResponse> Meals);

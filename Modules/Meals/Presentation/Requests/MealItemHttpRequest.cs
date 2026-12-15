namespace FoodDiary.Modules.Meals.Presentation.Requests;

public sealed record MealItemHttpRequest(
    Guid? ProductId,
    Guid? RecipeId,
    double Amount,
    Guid? SourceAiItemId = null,
    string? Origin = null) {
    public string? ExpectedRecipeRevision { get; init; }
    public int ExpectedProductRevision { get; init; }
    public string? ExpectedProductUnit { get; init; }
}

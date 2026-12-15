namespace FoodDiary.Modules.Meals.Application.Common;

public record MealItemInput(
    Guid? ProductId,
    Guid? RecipeId,
    double Amount,
    Guid? SourceAiItemId = null,
    string? Origin = null) {
    public string? ExpectedRecipeRevision { get; init; }
    public int ExpectedProductRevision { get; init; }
    public string? ExpectedProductUnit { get; init; }
}

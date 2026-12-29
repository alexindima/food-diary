namespace FoodDiary.Modules.Recipes.Domain.Nutrition;

public sealed class RecipePortion {
    public required double Amount { get; init; }
    public required bool ExceedsMacros { get; init; }
    public required bool MeetsProtein { get; init; }
}

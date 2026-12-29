namespace FoodDiary.Modules.Recipes.Contracts.Models;

public sealed record RecipeServingFilters(
    double? MaxCaloriesPerServing = null,
    double? MinProteinPerServing = null,
    double? RemainingCalories = null,
    double? RemainingProtein = null,
    double? RemainingFat = null,
    double? RemainingCarbs = null) {
    public bool IsActive => MaxCaloriesPerServing.HasValue || MinProteinPerServing.HasValue || RemainingCalories.HasValue;
}

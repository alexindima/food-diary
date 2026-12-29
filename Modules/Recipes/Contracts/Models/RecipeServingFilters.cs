namespace FoodDiary.Modules.Recipes.Contracts.Models;

public sealed record RecipeServingFilters(
    double? MaxCaloriesPerServing = null,
    double? MinProteinPerServing = null,
    double? RemainingCalories = null,
    double? RemainingProtein = null,
    double? RemainingFat = null,
    double? RemainingCarbs = null,
    double? MinCaloriesPerServing = null,
    bool SmartPortions = false,
    bool Snack = false,
    double? SnackCalories = null) {
    public bool IsActive => MaxCaloriesPerServing.HasValue || MinCaloriesPerServing.HasValue ||
        MinProteinPerServing.HasValue || RemainingCalories.HasValue;
}

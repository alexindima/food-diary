namespace FoodDiary.Modules.Meals.Application.Services;

internal readonly record struct MealNutritionInput(
    bool IsNutritionAutoCalculated,
    double? ManualCalories,
    double? ManualProteins,
    double? ManualFats,
    double? ManualCarbs,
    double? ManualFiber,
    double? ManualAlcohol) {
    public static MealNutritionInput Automatic => new(
        IsNutritionAutoCalculated: true, ManualCalories: null, ManualProteins: null,
        ManualFats: null, ManualCarbs: null, ManualFiber: null, ManualAlcohol: null);
}

namespace FoodDiary.Modules.Meals.Contracts.Models;

public sealed record MealTypeNutritionTotals(string Type, int MealCount, double Calories,
    double Proteins, double Fats, double Carbs, double Fiber);

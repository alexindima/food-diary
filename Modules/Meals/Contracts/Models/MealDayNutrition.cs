using System.Runtime.InteropServices;

namespace FoodDiary.Modules.Meals.Contracts.Models;

[StructLayout(LayoutKind.Auto)]
public readonly record struct MealDayNutrition(
    double TotalCalories, double TotalProteins, double TotalFats, double TotalCarbs, double TotalFiber, int MealCount);

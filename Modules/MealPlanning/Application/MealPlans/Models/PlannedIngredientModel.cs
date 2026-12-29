namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;

public sealed record PlannedIngredientModel(string Name, double? Amount, string? Unit, string? Note);

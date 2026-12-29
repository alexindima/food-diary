namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;

public sealed record PersonalPlanMealInput(int Day, string MealType, Guid RecipeId, int Servings);

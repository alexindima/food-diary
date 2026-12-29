namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.AddMealPlanRecipe;

public sealed record MealPlanRecipeDayInput(int Day, int Servings, bool Replace);

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;

public sealed record PersonalPlanProductInput(
    int Day, string MealType, Guid ProductId, double Amount, string ExpectedUnit, int ExpectedRevision);

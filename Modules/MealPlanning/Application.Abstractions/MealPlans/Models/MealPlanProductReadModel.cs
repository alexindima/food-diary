using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;

namespace FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;

public sealed record MealPlanProductReadModel(
    Guid Id, string MealType, double Amount, MealPlanProductSnapshot Product);

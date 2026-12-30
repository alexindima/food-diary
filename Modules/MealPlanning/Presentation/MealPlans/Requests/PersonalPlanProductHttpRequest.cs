using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Requests;

public sealed record PersonalPlanProductHttpRequest(
    [Range(1, 7)] int Day, [Required, MaxLength(32)] string MealType, Guid ProductId,
    double Amount, [Required, MaxLength(8)] string ExpectedUnit, int ExpectedRevision);

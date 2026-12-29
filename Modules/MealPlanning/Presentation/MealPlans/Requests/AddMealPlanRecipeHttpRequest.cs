using System.ComponentModel.DataAnnotations;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;

namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Requests;

public sealed record AddMealPlanRecipeHttpRequest(
    Guid RecipeId,
    [Required, StringLength(64, MinimumLength = 64)] string ExpectedRecipeRevision,
    [Required, MaxLength(32)] string MealType,
    [Required, MinLength(1), MaxLength(PlanDurationDays.MaximumDays)] IReadOnlyList<MealPlanRecipeDayHttpRequest> Days,
    [Required, StringLength(64, MinimumLength = 64)] string ExpectedRevision);

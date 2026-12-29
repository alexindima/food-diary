using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Requests;

public sealed record CreatePersonalMealPlanHttpRequest(
    [Required, MaxLength(256)] string Name,
    [Required, MinLength(1), MaxLength(28)] IReadOnlyList<PersonalPlanMealHttpRequest> Meals) {
    [MaxLength(64)]
    public string? ExpectedRevision { get; init; }
}

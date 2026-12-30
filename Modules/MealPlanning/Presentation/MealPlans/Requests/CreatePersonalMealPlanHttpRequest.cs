using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Requests;

public sealed record CreatePersonalMealPlanHttpRequest(
    [Required, MaxLength(256)] string Name,
    [Required, MaxLength(28)] IReadOnlyList<PersonalPlanMealHttpRequest> Meals) {
    [MaxLength(280)]
    public IReadOnlyList<PersonalPlanProductHttpRequest>? Products { get; init; }
    [MaxLength(64)]
    public string? ExpectedRevision { get; init; }
}

using FluentValidation;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.AddMealPlanRecipe;

public sealed class AddMealPlanRecipeCommandValidator : AbstractValidator<AddMealPlanRecipeCommand> {
    public AddMealPlanRecipeCommandValidator() {
        RuleFor(x => x.UserId).Must(id => id.HasValue && id.Value != Guid.Empty).WithErrorCode("Authentication.InvalidToken");
        RuleFor(x => x.PlanId).NotEmpty().WithErrorCode("MealPlan.InvalidId");
        RuleFor(x => x.RecipeId).NotEmpty().WithErrorCode("Validation.Required");
        RuleFor(x => x.MealType).Must(type => PersonalPlanDraft.ResolveMealType(type).HasValue)
            .WithErrorCode("Validation.Invalid").WithMessage("Select a valid meal type.");
        RuleFor(x => x.Days).Must(ValidDays)
            .WithErrorCode("Validation.Invalid").WithMessage("Choose distinct plan days and 1 to 100 servings per day.");
        RuleFor(x => x.ExpectedRevision).Must(CatalogMealPlanRevision.IsValid)
            .WithErrorCode("Validation.Invalid").WithMessage("Provide the original plan revision.");
        RuleFor(x => x.ExpectedRecipeRevision).Must(CatalogMealPlanRevision.IsValid)
            .WithErrorCode("Validation.Invalid").WithMessage("Provide the original recipe serving revision.");
    }

    internal static bool ValidDays(IReadOnlyList<MealPlanRecipeDayInput>? days) =>
        days is { Count: > 0 and <= PlanDurationDays.MaximumDays } &&
        days.All(day => day is { Day: >= 1 and <= PlanDurationDays.MaximumDays, Servings: >= 1 and <= 100 }) &&
        days.Select(day => day.Day).Distinct().Count() == days.Count;
}

using FluentValidation;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.CreatePersonalMealPlan;

public sealed class CreatePersonalMealPlanCommandValidator : AbstractValidator<CreatePersonalMealPlanCommand> {
    public CreatePersonalMealPlanCommandValidator() {
        RuleFor(x => x.UserId).NotEmpty().WithErrorCode("Authentication.InvalidToken");
        RuleFor(x => x).Must(command => PersonalPlanDraft.IsValid(command.Name, command.Meals, command.Products))
            .WithErrorCode("Validation.Invalid").WithMessage("Choose a valid name, meal slots and servings for your week.");
        RuleFor(x => x.ExpectedRevision).Must(CatalogMealPlanRevision.IsValid)
            .WithErrorCode("Validation.Invalid").WithMessage("Preview the selected meals before saving.");
    }
}

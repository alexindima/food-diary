using FluentValidation;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.PreviewPersonalMealPlan;

public sealed class PreviewPersonalMealPlanQueryValidator : AbstractValidator<PreviewPersonalMealPlanQuery> {
    public PreviewPersonalMealPlanQueryValidator() {
        RuleFor(x => x.UserId).NotEmpty().WithErrorCode("Authentication.InvalidToken");
        RuleFor(x => x).Must(query => PersonalPlanDraft.IsValid(query.Name, query.Meals, query.Products))
            .WithErrorCode("Validation.Invalid").WithMessage("Choose a valid name, meal slots and servings for your week.");
    }
}

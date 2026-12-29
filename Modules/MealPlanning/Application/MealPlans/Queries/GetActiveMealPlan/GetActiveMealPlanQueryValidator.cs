using FluentValidation;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetActiveMealPlan;

public sealed class GetActiveMealPlanQueryValidator : AbstractValidator<GetActiveMealPlanQuery> {
    public GetActiveMealPlanQueryValidator() {
        RuleFor(request => request.UserId).Must(id => id.HasValue && id.Value != Guid.Empty)
            .WithErrorCode("Authentication.InvalidToken").WithMessage("User ID is required.");
    }
}

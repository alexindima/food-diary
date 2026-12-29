using FluentValidation;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.FinishMealPlan;

public sealed class FinishMealPlanCommandValidator : AbstractValidator<FinishMealPlanCommand> {
    public FinishMealPlanCommandValidator() {
        RuleFor(request => request.UserId).Must(id => id.HasValue && id.Value != Guid.Empty)
            .WithErrorCode("Authentication.InvalidToken").WithMessage("User ID is required.");
        RuleFor(request => request.PlanId).NotEmpty()
            .WithErrorCode("MealPlan.InvalidId").WithMessage("Plan ID is required.");
    }
}

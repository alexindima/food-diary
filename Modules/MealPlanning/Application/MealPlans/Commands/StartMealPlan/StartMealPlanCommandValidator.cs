using FluentValidation;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.StartMealPlan;

public sealed class StartMealPlanCommandValidator : AbstractValidator<StartMealPlanCommand> {
    public StartMealPlanCommandValidator() {
        RuleFor(request => request.UserId).Must(id => id.HasValue && id.Value != Guid.Empty)
            .WithErrorCode("Authentication.InvalidToken").WithMessage("User ID is required.");
        RuleFor(request => request.PlanId).NotEmpty()
            .WithErrorCode("MealPlan.InvalidId").WithMessage("Plan ID is required.");
        RuleFor(request => request.StartDate).NotEmpty()
            .WithErrorCode("MealPlan.InvalidStartDate").WithMessage("Start date is required.");
        RuleFor(request => request.ExpectedScheduleRevision).Must(MealPlanScheduleRevision.IsValidForStart)
            .WithErrorCode("MealPlan.InvalidScheduleRevision").WithMessage("Provide the original meal plan schedule revision.");
    }
}

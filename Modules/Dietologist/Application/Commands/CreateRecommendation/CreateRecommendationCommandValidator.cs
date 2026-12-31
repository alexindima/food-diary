using FluentValidation;

namespace FoodDiary.Modules.Dietologist.Application.Commands.CreateRecommendation;

public sealed class CreateRecommendationCommandValidator : AbstractValidator<CreateRecommendationCommand> {
    public CreateRecommendationCommandValidator() {
        RuleFor(x => x.UserId)
            .NotNull()
            .WithErrorCode("Authentication.InvalidToken")
            .Must(id => id is not null && id.Value != Guid.Empty)
            .WithErrorCode("Authentication.InvalidToken");

        RuleFor(x => x.ClientUserId)
            .NotEmpty()
            .WithErrorCode("Validation.Required")
            .WithMessage("Client user ID is required");

        RuleFor(x => x.MealId)
            .NotEqual(Guid.Empty)
            .WithErrorCode("Validation.Invalid");

        RuleFor(x => x.Text)
            .NotEmpty()
            .WithErrorCode("Validation.Required")
            .WithMessage("Recommendation text is required")
            .MaximumLength(2000)
            .WithErrorCode("Validation.Invalid")
            .WithMessage("Recommendation text must be at most 2000 characters");
    }
}

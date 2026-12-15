using FluentValidation;

namespace FoodDiary.Modules.Fasting.Application.Commands.ExtendActiveFasting;

public sealed class ExtendActiveFastingCommandValidator : AbstractValidator<ExtendActiveFastingCommand> {
    public ExtendActiveFastingCommandValidator() {
        RuleFor(x => x.ExpectedSessionId).NotEmpty().WithErrorCode("Validation.Invalid");
        RuleFor(x => x.ExpectedDurationRevision).GreaterThanOrEqualTo(0).WithErrorCode("Validation.Invalid");

        RuleFor(x => x.UserId)
            .NotNull()
            .WithErrorCode("Authentication.InvalidToken")
            .Must(id => id is not null && id.Value != Guid.Empty)
            .WithErrorCode("Authentication.InvalidToken");

        RuleFor(x => x.AdditionalHours)
            .GreaterThan(0)
            .WithErrorCode("Validation.Invalid")
            .WithMessage("Additional fasting hours must be greater than zero");
    }
}

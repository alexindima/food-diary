using System.Globalization;
using FluentValidation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;

namespace FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Commands.CreateWaistEntry;

public sealed class CreateWaistEntryCommandValidator : AbstractValidator<CreateWaistEntryCommand> {
    public CreateWaistEntryCommandValidator() {
        RuleFor(c => c.UserId)
            .Cascade(CascadeMode.Stop)
            .NotNull()
            .WithErrorCode("Authentication.InvalidToken")
            .WithMessage("Unable to identify user")
            .Must(userId => userId.HasValue && userId.Value != Guid.Empty)
            .WithErrorCode("Authentication.InvalidToken")
            .WithMessage("Unable to identify user");

        RuleFor(c => c.CircumferenceCm)
            .GreaterThan(0)
            .LessThanOrEqualTo(MeasuredWaistCm.MaxValue)
            .WithErrorCode("Validation.Invalid")
            .WithMessage(string.Create(CultureInfo.InvariantCulture, $"CircumferenceCm must be in range (0, {MeasuredWaistCm.MaxValue}]."));
    }
}

using System.Globalization;
using FluentValidation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;

namespace FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Commands.UpdateWaistEntry;

public sealed class UpdateWaistEntryCommandValidator : AbstractValidator<UpdateWaistEntryCommand> {
    public UpdateWaistEntryCommandValidator() {
        RuleFor(c => c.ExpectedRevision)
            .NotEmpty()
            .Matches("^[0-9a-f]{64}$")
            .WithErrorCode("Validation.Invalid");

        RuleFor(c => c.UserId)
            .Cascade(CascadeMode.Stop)
            .NotNull()
            .WithErrorCode("Authentication.InvalidToken")
            .WithMessage("Unable to identify user")
            .Must(userId => userId.HasValue && userId.Value != Guid.Empty)
            .WithErrorCode("Authentication.InvalidToken")
            .WithMessage("Unable to identify user");

        RuleFor(c => c.WaistEntryId)
            .NotEqual(Guid.Empty)
            .WithErrorCode("Validation.Required")
            .WithMessage("WaistEntryId is required.");

        RuleFor(c => c.CircumferenceCm)
            .GreaterThan(0)
            .LessThanOrEqualTo(MeasuredWaistCm.MaxValue)
            .WithErrorCode("Validation.Invalid")
            .WithMessage(string.Create(CultureInfo.InvariantCulture, $"CircumferenceCm must be in range (0, {MeasuredWaistCm.MaxValue}]."));
    }
}

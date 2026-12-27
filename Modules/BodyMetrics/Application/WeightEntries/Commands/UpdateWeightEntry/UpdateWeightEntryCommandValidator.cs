using System.Globalization;
using FluentValidation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;

namespace FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Commands.UpdateWeightEntry;

public sealed class UpdateWeightEntryCommandValidator : AbstractValidator<UpdateWeightEntryCommand> {
    public UpdateWeightEntryCommandValidator() {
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

        RuleFor(c => c.WeightEntryId)
            .NotEqual(Guid.Empty)
            .WithErrorCode("Validation.Required")
            .WithMessage("WeightEntryId is required.");

        RuleFor(c => c.WeightKg)
            .GreaterThan(0)
            .LessThanOrEqualTo(MeasuredWeightKg.MaxValue)
            .WithErrorCode("Validation.Invalid")
            .WithMessage(string.Create(CultureInfo.InvariantCulture, $"WeightKg must be in range (0, {MeasuredWeightKg.MaxValue}]."));
    }
}

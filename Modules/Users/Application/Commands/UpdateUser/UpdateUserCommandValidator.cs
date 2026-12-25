using FluentValidation;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Domain.ValueObjects;
using System.Globalization;

namespace FoodDiary.Modules.Users.Application.Commands.UpdateUser;

public sealed class UpdateUserCommandValidator : AbstractValidator<UpdateUserCommand> {
    public UpdateUserCommandValidator() {
        RuleFor(x => x.TimeZoneId).Must(UserTimeZoneInput.IsValid)
            .WithErrorCode("Validation.Invalid").WithMessage("TimeZoneId must be a valid IANA time zone or UTC.");
        RuleFor(x => x.MeasurementSystem).Must(User.IsValidMeasurementSystem)
            .WithErrorCode("Validation.Invalid").WithMessage("MeasurementSystem must be metric or imperial.")
            .When(x => x.MeasurementSystemSpecified || x.MeasurementSystem is not null);
        RuleFor(x => x.UserId)
            .Cascade(CascadeMode.Stop)
            .NotNull()
            .WithErrorCode("Authentication.InvalidToken")
            .WithMessage("Unable to identify user")
            .Must(userId => userId.HasValue && userId.Value != Guid.Empty)
            .WithErrorCode("Authentication.InvalidToken")
            .WithMessage("Unable to identify user");

        When(x => x.WeightKg.HasValue, () => {
            RuleFor(x => x.WeightKg)
                .GreaterThan(0)
                .LessThanOrEqualTo(ProfileWeightKg.MaxValue)
                .WithErrorCode("Validation.Invalid")
                .WithMessage(string.Create(CultureInfo.InvariantCulture, $"WeightKg must be in range (0, {ProfileWeightKg.MaxValue}]"));
        });

        When(x => x.HeightCm.HasValue, () => {
            RuleFor(x => x.HeightCm)
                .GreaterThan(0)
                .LessThanOrEqualTo(ProfileHeightCm.MaxValue)
                .WithErrorCode("Validation.Invalid")
                .WithMessage(string.Create(CultureInfo.InvariantCulture, $"HeightCm must be in range (0, {ProfileHeightCm.MaxValue}]"));
        });

        RuleFor(x => x.BirthDate).Must(User.IsValidBirthDate)
            .WithErrorCode("Validation.Invalid").WithMessage("BirthDate cannot be in the future.");
        RuleFor(x => x.HydrationGoal).Must(UserActivityGoals.IsValidHydrationGoal)
            .WithErrorCode("Validation.Invalid").WithMessage("HydrationGoal must be finite and non-negative.");
        RuleFor(x => x.ExpectedGoalsRevision).NotEmpty()
            .WithErrorCode("Validation.Invalid").WithMessage("Provide the version of the goals being changed.")
            .When(x => x.HydrationGoal.HasValue || x.HydrationGoalSpecified);

        When(x => x.StepGoal.HasValue, () => {
            RuleFor(x => x.StepGoal)
                .GreaterThanOrEqualTo(0)
                .WithErrorCode("Validation.Invalid")
                .WithMessage("StepGoal must be greater than or equal to 0");
        });
    }
}

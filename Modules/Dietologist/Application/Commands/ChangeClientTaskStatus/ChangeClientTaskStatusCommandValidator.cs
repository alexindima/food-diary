using FluentValidation;

namespace FoodDiary.Modules.Dietologist.Application.Commands.ChangeClientTaskStatus;

public sealed class ChangeClientTaskStatusCommandValidator : AbstractValidator<ChangeClientTaskStatusCommand> {
    public ChangeClientTaskStatusCommandValidator() {
        RuleFor(command => command.TaskId).NotEmpty();
        RuleFor(command => command.MealId).NotEqual(Guid.Empty);
        RuleFor(command => command.ExpectedStatusChangedAtUtc)
            .Must(static value => !value.HasValue || value.Value.Kind != DateTimeKind.Unspecified)
            .WithMessage("ExpectedStatusChangedAtUtc must include a UTC offset.");
        RuleFor(command => command.Status)
            .Must(status =>
                string.Equals(status, "Open", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(status, "Completed", StringComparison.OrdinalIgnoreCase));
    }
}

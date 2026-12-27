using FluentValidation;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Policies;

namespace FoodDiary.Modules.Dietologist.Application.AttentionSignals.Commands.SetAttentionSignalState;

public sealed class SetAttentionSignalStateCommandValidator : AbstractValidator<SetAttentionSignalStateCommand> {
    public const int MaximumSignalIdLength = 200;

    public SetAttentionSignalStateCommandValidator() {
        RuleFor(command => command.ClientUserId).NotEmpty();
        RuleFor(command => command.SignalId).NotEmpty().MaximumLength(MaximumSignalIdLength);
        RuleFor(command => command.Action).Must(AttentionSignalStatePolicy.IsSupported);
        RuleFor(command => command.SnoozedUntilUtc)
            .NotNull()
            .When(command => AttentionSignalStatePolicy.IsSnooze(command.Action));
    }
}

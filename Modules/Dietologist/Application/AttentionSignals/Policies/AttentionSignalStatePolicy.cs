using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Commands.SetAttentionSignalState;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.AttentionSignals.Policies;

internal static class AttentionSignalStatePolicy {
    public static bool IsSupported(string action) => IsAcknowledgement(action) || IsSnooze(action);

    public static bool IsSnooze(string action) =>
        string.Equals(action, "Snooze", StringComparison.OrdinalIgnoreCase);

    public static Result<AttentionSignalState> Decide(SetAttentionSignalStateCommand command, DateTime nowUtc) {
        DateTime? suppliedUntilUtc = command.SnoozedUntilUtc?.ToUniversalTime();
        if (IsAcknowledgement(command.Action)) {
            return Result.Success<AttentionSignalState>(new AttentionSignalState.Acknowledged(suppliedUntilUtc));
        }

        if (!IsSnooze(command.Action)) {
            return Result.Failure<AttentionSignalState>(Errors.Validation.Invalid(
                nameof(command.Action), "Action must be Acknowledge or Snooze."));
        }

        if (suppliedUntilUtc is not { } untilUtc || untilUtc <= nowUtc) {
            return Result.Failure<AttentionSignalState>(Errors.Validation.Invalid(
                nameof(command.SnoozedUntilUtc), "Snooze end must be in the future."));
        }

        return Result.Success<AttentionSignalState>(new AttentionSignalState.Snoozed(untilUtc));
    }

    private static bool IsAcknowledgement(string action) =>
        string.Equals(action, "Acknowledge", StringComparison.OrdinalIgnoreCase);
}

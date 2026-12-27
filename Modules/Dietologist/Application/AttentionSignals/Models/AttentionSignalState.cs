namespace FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;

internal closed class AttentionSignalState {
    private AttentionSignalState() { }

    public sealed class Acknowledged(DateTime? suppliedUntilUtc = null) : AttentionSignalState {
        // Older clients may include this date. It is retained for audit only and does not expire an acknowledgement.
        public DateTime? SuppliedUntilUtc { get; } = suppliedUntilUtc;
    }

    public sealed class Snoozed(DateTime untilUtc) : AttentionSignalState {
        public DateTime UntilUtc { get; } = untilUtc;
    }

    public bool IsVisibleAt(DateTime nowUtc) =>
        this is Snoozed snoozed && snoozed.UntilUtc <= nowUtc;
}

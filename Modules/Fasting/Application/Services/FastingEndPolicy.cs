using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;

namespace FoodDiary.Modules.Fasting.Application.Services;

internal static class FastingEndPolicy {
    public static void End(FastingPlan plan, FastingOccurrence occurrence, DateTime endedAtUtc) {
        if (occurrence.TargetHours is null) {
            occurrence.Complete(endedAtUtc);
        } else if (!TryCompleteAtTarget(occurrence, endedAtUtc)) {
            occurrence.Interrupt(endedAtUtc);
        }

        plan.Stop(endedAtUtc);
    }

    // Advancing a cycle closes the current window but keeps the plan active.
    public static bool TryCompleteAtTarget(FastingOccurrence occurrence, DateTime endedAtUtc) {
        if (occurrence.TargetHours is not { } target || endedAtUtc - occurrence.StartedAtUtc < TimeSpan.FromHours(target)) {
            return false;
        }

        occurrence.Complete(endedAtUtc);
        return true;
    }
}
